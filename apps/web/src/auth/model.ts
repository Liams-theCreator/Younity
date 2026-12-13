export type LoginCredentials = {
  email: string
  password: string
}

export type UserRole = 'STUDENT' | 'ORGANIZER' | 'ADMIN'

export type UserStatus = 'PENDING' | 'ACTIVE' | 'SUSPENDED'

export type OrganizationStatus =
  | 'PENDING'
  | 'NEEDS_CHANGES'
  | 'APPROVED'
  | 'REJECTED'

export type AuthAccessProfile = {
  onboarding?: {
    complete: boolean
    nextStep: 'NONE' | 'SELECT_INTERESTS' | 'COMPLETE_ORGANIZER_APPLICATION'
  }
  approvalAcknowledged?: boolean
  role?: UserRole
  userStatus?: UserStatus
  organizationStatus?: OrganizationStatus | null
}

export type SessionUser = {
  timing?: { deadline: number; extensions: number }
  application?: {
    id: string
    status: OrganizationStatus
    reviewerNote: string | null
  } | null
  onboarding?: AuthAccessProfile['onboarding']
  approvalAcknowledged?: boolean
  id: string | number
  email: string
  role: UserRole
  userStatus: UserStatus
  organizationStatus: OrganizationStatus | null
}

type LoginErrorCode =
  | 'EMAIL_NOT_VERIFIED'
  | 'INVALID_CREDENTIALS'
  | 'ACCOUNT_UNAVAILABLE'
  | 'ACCOUNT_SUSPENDED'
  | 'NETWORK_ERROR'
  | 'SERVICE_UNAVAILABLE'
  | 'SESSION_NOT_ESTABLISHED'

export const accountSuspendedMessage = 'Your account has been deactivated. Contact an administrator if you think this is a mistake.'

const loginMessages: Record<LoginErrorCode, string> = {
  EMAIL_NOT_VERIFIED:
    'Verify your email before signing in. You can request a new verification code.',
  INVALID_CREDENTIALS: 'Email or password is incorrect.',
  ACCOUNT_SUSPENDED: accountSuspendedMessage,
  ACCOUNT_UNAVAILABLE: 'Your account cannot sign in. Please contact support.',
  NETWORK_ERROR: 'Unable to connect. Check your connection and try again.',
  SERVICE_UNAVAILABLE:
    'Sign-in is temporarily unavailable. Please try again later.',
  SESSION_NOT_ESTABLISHED:
    'Your session could not be established. Please try again.',
}

export class LoginError extends Error {
  readonly code: LoginErrorCode

  constructor(code: LoginErrorCode) {
    super(loginMessages[code])
    this.name = 'LoginError'
    this.code = code
  }
}

type LogoutErrorCode =
  | 'NETWORK_ERROR'
  | 'SERVICE_UNAVAILABLE'
  | 'SESSION_STILL_ACTIVE'

const logoutMessages: Record<LogoutErrorCode, string> = {
  NETWORK_ERROR:
    'We could not confirm sign-out. Check your connection and try again.',
  SERVICE_UNAVAILABLE: 'Sign-out is temporarily unavailable. Please try again.',
  SESSION_STILL_ACTIVE:
    'Your session is still active. Please try signing out again.',
}

export class LogoutError extends Error {
  readonly code: LogoutErrorCode

  constructor(code: LogoutErrorCode) {
    super(logoutMessages[code])
    this.name = 'LogoutError'
    this.code = code
  }
}