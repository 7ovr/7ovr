#!/usr/bin/env node
import { generateAdminCredentials } from "@7ovr/core/auth";
const { password, passwordHash, secret } = await generateAdminCredentials();
console.log("Admin password: " + password);
console.log("ANALYTICS_ADMIN_PASSWORD_HASH=" + passwordHash);
console.log("BETTER_AUTH_SECRET=" + secret);
