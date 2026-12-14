#!/usr/bin/env node
import { generateAdminCredentials } from "@7ovr/core/auth";
import { maxPasswordLength } from "@7ovr/core/limits";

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
    if (password.length > maxPasswordLength + 2)
      throw new Error("Password exceeds 1024 characters");
  }
  password = password.replace(/\r?\n$/, "");
}
if (supplied && Array.from(password).length < 15)
  console.warn(
    "Use a unique password of at least 15 characters or let cms-credentials generate one.",
  );
const result = await generateAdminCredentials(supplied ? password : undefined);
if (!supplied) console.log("Editor password: " + result.password);
console.log("CMS_ADMIN_PASSWORD_HASH=" + result.passwordHash);
console.log("BETTER_AUTH_SECRET=" + result.secret);
