export function authOptions() {
  const web = process.env.GOOGLE_CLIENT_ID?.trim();
  const android = process.env.GOOGLE_ANDROID_CLIENT_ID?.trim();
  const google = Boolean(web && process.env.GOOGLE_CLIENT_SECRET?.trim());
  // Credential Manager requests an ID token addressed to the web backend.
  const project = (id?: string) =>
    id?.match(/^(\d+)-[\w-]+\.apps\.googleusercontent\.com$/)?.[1];
  const mobile =
    google &&
    web !== android &&
    project(web) &&
    project(web) === project(android);
  return {
    email: Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM),
    google,
    googleServerClientId: mobile ? web : null,
  };
}
