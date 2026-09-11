import { createRequire } from "node:module";
const require = createRequire(
  new URL("../functions/package.json", import.meta.url),
);
const { initializeApp, applicationDefault } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const email = process.argv[2];
if (!email || !process.env.GOOGLE_CLOUD_PROJECT)
  throw new Error(
    "Set GOOGLE_CLOUD_PROJECT and pass the operator email. Uses ADC; never put credentials in source.",
  );
initializeApp({
  credential: applicationDefault(),
  projectId: process.env.GOOGLE_CLOUD_PROJECT,
});
const user = await getAuth().getUserByEmail(email);
await getAuth().setCustomUserClaims(user.uid, {
  ...user.customClaims,
  operator: true,
});
console.log("Operator claim granted. Sign out and sign in again.");
