import "server-only";
import { env } from "@/lib/server/env";

// Verifica el token de hCaptcha. Sin HCAPTCHA_SECRET_KEY (desarrollo) no se exige.
export async function verifyCaptcha(token: string | undefined, ip: string | null) {
  const secret = env.hcaptchaSecretKey;
  if (!secret) return true;
  if (!token) return false;
  const body = new URLSearchParams({ secret, response: token });
  if (ip) body.set("remoteip", ip);
  const sitekey = env.hcaptchaSiteKey;
  if (sitekey) body.set("sitekey", sitekey);
  try {
    const res = await fetch("https://api.hcaptcha.com/siteverify", { method: "POST", body });
    const data = (await res.json()) as { success?: boolean };
    return !!data.success;
  } catch {
    return false;
  }
}
