import { notFound } from "@tanstack/react-router";
import { and, eq } from "drizzle-orm";

import { ownedProject } from "~/lib/access";
import { decryptSecret, encryptSecret } from "~/lib/crypto";
import { db } from "~/lib/db";
import { project, secret } from "~/lib/db/schema";
import { uuidv7 } from "~/lib/id";

import type { SetSecretInput, SetSecretsInput, UpdateSecretInput } from "./schemas";

export async function listSecrets(userId: string, projectId: string) {
  const owner = await ownedProject(userId, projectId);
  const rows = await db
    .select({ id: secret.id, name: secret.name, updatedAt: secret.updatedAt })
    .from(secret)
    .where(eq(secret.projectId, owner.id))
    .orderBy(secret.name);
  return rows.map((row) => ({ ...row, updatedAt: row.updatedAt.getTime() }));
}

export async function setSecret(userId: string, input: SetSecretInput) {
  const owner = await ownedProject(userId, input.projectId);
  const valueEncrypted = encryptSecret(input.value);
  await db
    .insert(secret)
    .values({ id: uuidv7(), projectId: owner.id, name: input.name, valueEncrypted })
    .onConflictDoUpdate({
      target: [secret.projectId, secret.name],
      set: { valueEncrypted, updatedAt: new Date() },
    });
}

export async function setSecrets(userId: string, input: SetSecretsInput) {
  const owner = await ownedProject(userId, input.projectId);
  await db.transaction(async (tx) => {
    for (const entry of input.secrets) {
      const valueEncrypted = encryptSecret(entry.value);
      await tx
        .insert(secret)
        .values({ id: uuidv7(), projectId: owner.id, name: entry.name, valueEncrypted })
        .onConflictDoUpdate({
          target: [secret.projectId, secret.name],
          set: { valueEncrypted, updatedAt: new Date() },
        });
    }
  });
}

async function ownedSecret(userId: string, secretId: string) {
  const [found] = await db
    .select({ id: secret.id, valueEncrypted: secret.valueEncrypted })
    .from(secret)
    .innerJoin(project, eq(project.id, secret.projectId))
    .where(and(eq(secret.id, secretId), eq(project.ownerId, userId)));
  if (!found) throw notFound();
  return found;
}

export async function revealSecret(userId: string, secretId: string) {
  const found = await ownedSecret(userId, secretId);
  return { value: decryptSecret(found.valueEncrypted) };
}

export async function updateSecret(userId: string, input: UpdateSecretInput) {
  const found = await ownedSecret(userId, input.secretId);
  await db
    .update(secret)
    .set({ valueEncrypted: encryptSecret(input.value), updatedAt: new Date() })
    .where(eq(secret.id, found.id));
}

export async function deleteSecret(userId: string, secretId: string) {
  const [found] = await db
    .select({ id: secret.id })
    .from(secret)
    .innerJoin(project, eq(project.id, secret.projectId))
    .where(and(eq(secret.id, secretId), eq(project.ownerId, userId)));
  if (!found) throw notFound();
  await db.delete(secret).where(eq(secret.id, found.id));
}

export async function deleteSecretByName(userId: string, projectId: string, name: string) {
  const owner = await ownedProject(userId, projectId);
  const deleted = await db
    .delete(secret)
    .where(and(eq(secret.projectId, owner.id), eq(secret.name, name)))
    .returning({ id: secret.id });
  if (deleted.length === 0) throw new Error(`There is no secret named ${name}.`);
}
