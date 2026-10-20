export type AuthUser = {
  id: number;
  name: string;
  email: string;
  created_at: string;
  email_verified: boolean;
  has_password: boolean;
  google_linked: boolean;
  bio?: string;
  phone?: string;
  profile_photo_key?: string;
  profile_photo_url?: string;
};

export type LoginPayload = {
  email: string;
  password: string;
};

export type RegisterPayload = {
  name: string;
  email: string;
  password: string;
};

export type AuthProviders = {
  google: boolean;
  apple: boolean;
  apple_client_id?: string;
};
