const emailShape = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function looksLikeEmail(value: string) {
  return value.includes("@") && emailShape.test(value);
}

export function publicCreatorName(
  requested: string | undefined,
  owner: { name: string; email: string },
) {
  const name = requested?.trim() || owner.name.trim() || "Anonymous";
  if (looksLikeEmail(name) || name.toLowerCase() === owner.email.toLowerCase()) {
    return "Anonymous";
  }
  return name;
}
