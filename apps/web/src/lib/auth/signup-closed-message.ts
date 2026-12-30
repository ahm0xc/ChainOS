export const signupClosedMessage = "Registration is closed on this instance.";

export const signInFailedMessage = "Could not sign you in.";

export function loginErrorMessage(error: string | undefined) {
  if (!error) return;
  if (error === "SIGNUP_CLOSED" || error === "signup_disabled") return signupClosedMessage;
  return signInFailedMessage;
}
