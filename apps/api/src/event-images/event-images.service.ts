import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  StreamableFile,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { mkdir, open, unlink, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';

import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

const filenamePattern =
  /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}\.(png|jpg|webp)$/;
const imagePath = '/api/organizer-event-images/';

export type EventImageFile = { buffer: Buffer; mimetype: string };
export const eventImageLimit = 5 * 1024 * 1024;

function imageExtension(file: EventImageFile) {
  const bytes = file.buffer;
  if (
    file.mimetype === 'image/png' &&
    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return 'png';
  if (
    file.mimetype === 'image/jpeg' &&
    bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))
  )
    return 'jpg';
  if (
    file.mimetype === 'image/webp' &&
    bytes.subarray(0, 4).toString() === 'RIFF' &&
    bytes.subarray(8, 12).toString() === 'WEBP'
  )
    return 'webp';
  throw new BadRequestException('Choose a PNG, JPG or WebP image.');
}

@Injectable()
export class EventImagesService {
  private readonly logger = new Logger(EventImagesService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  private directory() {
    return resolve(
      this.config.get<string>('EVENT_IMAGE_DIRECTORY') ??
        'uploads/event-images',
    );
  }

  async upload(ownerId: string, file: EventImageFile | undefined) {
    if (!file?.buffer?.length || file.buffer.length > eventImageLimit) {
      throw new BadRequestException(
        'Choose a PNG, JPG or WebP image up to 5 MB.',
      );
    }
    const extension = imageExtension(file);
    const filename = `${randomUUID()}.${extension}`;
    const directory = this.directory();
    await mkdir(directory, { recursive: true });
    const url = new URL(
      `${imagePath}${filename}`,
      this.config.getOrThrow<string>('FRONTEND_ORIGIN'),
    ).href;
    const path = join(directory, filename);
    await writeFile(path, file.buffer, { flag: 'wx' });
    try {
      await this.prisma.managedEventImage.create({
        data: { filename, ownerId },
      });
    } catch (error) {
      await unlink(path).catch(() =>
        this.logger.error(`Could not clean up upload ${filename}`),
      );
      throw error;
    }
    return { url };
  }

  filenameFromUrl(url: string | null | undefined) {
    if (!url) return null;
    try {
      const path = decodeURIComponent(new URL(url).pathname);
      const filename = path.slice(imagePath.length);
      return path.startsWith(imagePath) && filenamePattern.test(filename)
        ? filename
        : null;
    } catch {
      return null;
    }
  }

  private async lockImage(tx: Prisma.TransactionClient, filename: string) {
    const [image] = await tx.$queryRaw<
      { ownerId: string; removedAt: Date | null }[]
    >`
      SELECT owner_id AS "ownerId", removed_at AS "removedAt"
      FROM managed_event_images WHERE filename = ${filename} FOR UPDATE
    `;
    return image;
  }

  async assertAttachable(
    tx: Prisma.TransactionClient,
    ownerId: string,
    url: string | null | undefined,
  ) {
    const filename = this.filenameFromUrl(url);
    if (!filename) return;
    const image = await this.lockImage(tx, filename);
    // Old URLs may predate the registry. Preserve their existing behavior.
    if (
      image &&
      (image.ownerId !== ownerId || image.removedAt || !url?.includes(filename))
    ) {
      throw new BadRequestException(
        'imageUrl must reference an available image you uploaded.',
      );
    }
  }

  async remove(ownerId: string, filename: string) {
    if (!(await this.removeIfUnused(ownerId, filename, true)))
      throw new NotFoundException('Image not found.');
  }

  async cleanupReplaced(
    ownerId: string,
    previous: string | null,
    current: string | null,
  ) {
    const filename = this.filenameFromUrl(previous);
    if (!filename || filename === this.filenameFromUrl(current)) return;
    try {
      await this.removeIfUnused(ownerId, filename, false);
    } catch (error) {
      this.logger.warn(
        `Could not clean up unused event image ${filename}`,
        error,
      );
    }
  }

  private async removeIfUnused(
    ownerId: string,
    filename: string,
    explicit: boolean,
  ) {
    if (!filenamePattern.test(filename)) return false;
    const removable = await this.prisma.$transaction(async (tx) => {
      const image = await this.lockImage(tx, filename);
      if (!image || image.ownerId !== ownerId) return false;
      if (image.removedAt) return true;
      // Match the filename across historical origins and query strings.
      const referenced = await tx.event.findFirst({
        where: { imageUrl: { contains: filename, mode: 'insensitive' } },
        select: { id: true },
      });
      if (referenced) {
        if (explicit)
          throw new ConflictException('This image is still used by an event.');
        return false;
      }
      await tx.managedEventImage.update({
        where: { filename },
        data: { removedAt: new Date() },
      });
      return true;
    });
    if (!removable) return false;
    // Keep the tombstone so a stale editor cannot attach a removed file.
    try {
      await unlink(join(this.directory(), filename));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    return true;
  }

  async read(filename: string) {
    if (!filenamePattern.test(filename)) {
      throw new NotFoundException('Image not found.');
    }
    let file;
    try {
      file = await open(join(this.directory(), filename), 'r');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT')
        throw new NotFoundException('Image not found.');
      throw error;
    }
    const type = filename.endsWith('.jpg')
      ? 'image/jpeg'
      : filename.endsWith('.png')
        ? 'image/png'
        : 'image/webp';
    return new StreamableFile(file.createReadStream(), { type });
  }
}
