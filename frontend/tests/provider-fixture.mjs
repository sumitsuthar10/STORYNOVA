// Offline Clerk signing key endpoint, loaded only by check-clerk.mjs.
globalThis.fetch = async (url) => {
  if (url !== "https://test.clerk.accounts.dev/.well-known/jwks.json")
    throw Error("Unexpected request");
  return Response.json({ keys: [JSON.parse(process.env.FIXTURE_JWK)] });
};
