import type { Theme } from "../../shared/types";

export interface UsersTable {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  email_verified_at: number | string | null;
  avatar_key: string | null;
  avatar_updated_at: number | string | null;
  theme: Theme;
  created_at: number | string;
}

export interface EmailChangeCodesTable {
  user_id: string;
  new_email: string;
  code_hash: string;
  expires_at: number | string;
  attempts: number | string;
  sent_at: number | string;
}

export interface EmailVerificationCodesTable {
  user_id: string;
  code_hash: string;
  expires_at: number | string;
  attempts: number | string;
  sent_at: number | string;
}

export interface UserIdentitiesTable {
  provider: string;
  subject: string;
  user_id: string;
  email: string | null;
  created_at: number | string;
}

export interface SessionsTable {
  token_hash: string;
  user_id: string;
  created_at: number | string;
  expires_at: number | string;
  user_agent: string | null;
}

export interface Database {
  users: UsersTable;
  email_change_codes: EmailChangeCodesTable;
  email_verification_codes: EmailVerificationCodesTable;
  user_identities: UserIdentitiesTable;
  sessions: SessionsTable;
}
