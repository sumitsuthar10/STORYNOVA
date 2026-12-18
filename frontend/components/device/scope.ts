let owner = "";
export function selectOwner(id: string) {
  if (owner || !/^[0-9a-f-]{36}$/.test(id)) throw Error("Invalid workspace");
  owner = id;
}
export function libraryName() {
  if (process.env.NEXT_PUBLIC_ACCOUNTS === "1" && !owner)
    throw Error("Sign in to open your workspace");
  return owner ? "storynova-device-" + owner : "storynova-device";
}
