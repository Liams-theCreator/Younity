import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { join } from 'node:path';

// Preload only for isolated acceptance stacks. Capture no unrelated messages.
const directory = process.env.VERIFICATION_TEST_MAIL_DIR;
if (!directory || process.env.SMTP_PASSWORD !== 'verification-test-fixture') {
  throw new Error('Configure the isolated verification mail fixture before preloading it.');
}
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'nodemailer') return { url: import.meta.url, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

export const createTransport = () => ({
  async sendMail(message) {
    if (message.subject !== 'Verify your Younity email') return;
    const code = message.text?.match(/^([0-9]{6})$/m)?.[1];
    if (!code || !message.to.endsWith('@example.test')) {
      throw new Error('Invalid verification test message.');
    }
    const name = createHash('sha256').update(message.to).digest('hex');
    // The Docker smoke test shares this private directory with the runner's group.
    writeFileSync(join(directory, name), code, { mode: 0o640 });
  },
});
