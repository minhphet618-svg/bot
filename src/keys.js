import { randomBytes, createHash } from "node:crypto";

export function makeKey() {
  const raw = randomBytes(18).toString("hex").toUpperCase();
  return `LIGHT-${raw.match(/.{1,6}/g).join("-")}`;
}

export function hashDevice(value) {
  return createHash("sha256").update(value).digest("hex");
}
