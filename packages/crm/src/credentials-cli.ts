#!/usr/bin/env node
import { randomBytes } from "node:crypto";
import { hashAdminPassword } from "@7ovr/core/auth";

const password = randomBytes(24).toString("base64url");
console.log("Admin password: " + password);
console.log("CRM_ADMIN_PASSWORD_HASH=" + (await hashAdminPassword(password)));
console.log("BETTER_AUTH_SECRET=" + randomBytes(32).toString("hex"));
