import { Type } from "@fastify/type-provider-typebox";

export const EMAIL = Type.String({ minLength: 1, maxLength: 254 });
export const PASSWORD = Type.String({ minLength: 1, maxLength: 1024 });
export const NAME = Type.String({ minLength: 1, maxLength: 60 });
export const CODE = Type.String({ minLength: 1, maxLength: 16 });
export const USER_ID_PARAM = Type.Object({ userId: Type.String({ minLength: 1 }) });

export const RegisterBody = Type.Object({ email: EMAIL, name: NAME, password: PASSWORD });
export const LoginBody = Type.Object({ email: EMAIL, password: PASSWORD });
export const VerifyEmailBody = Type.Object({ email: EMAIL, code: CODE });
export const ResendVerificationBody = Type.Object({ email: EMAIL });

export const UpdateNameBody = Type.Object({ name: NAME });
export const UpdateEmailBody = Type.Object({ email: EMAIL });
export const ConfirmEmailBody = Type.Object({ code: CODE });
export const ChangePasswordBody = Type.Object({ currentPassword: PASSWORD, newPassword: PASSWORD });
export const ThemeBody = Type.Object({
  theme: Type.Union([Type.Literal("light"), Type.Literal("dark")]),
});

export const BatchUsersBody = Type.Object({
  ids: Type.Array(Type.String({ minLength: 1 }), { maxItems: 500 }),
});
export const EmailLookupBody = Type.Object({ email: EMAIL });

export const GoogleTokenBody = Type.Object({ idToken: Type.String({ minLength: 1, maxLength: 8192 }) });
