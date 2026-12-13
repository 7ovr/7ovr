#!/usr/bin/env node
import { randomBytes } from "node:crypto";
import { hashPassword } from "better-auth/crypto";

const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== "--stdin")) {
  throw new Error("Usage: cms-credentials [--stdin]");
}
const supplied = args[0] === "--stdin";
let password = "";
if (supplied) {
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) {
    password += chunk;
    if (password.length > 1026) throw new Error("Password exceeds 1024 characters");
  }
  password = password.replace(/\r?\n$/, "");
} else {
  password = randomBytes(24).toString("base64url");
}
if (!password || password.length > 1024)
  throw new Error("Expected a password between 1 and 1024 characters");
if (!supplied) console.log("Editor password: " + password);
console.log("CMS_ADMIN_PASSWORD_HASH=" + (await hashPassword(password)));
console.log("BETTER_AUTH_SECRET=" + randomBytes(32).toString("hex"));
