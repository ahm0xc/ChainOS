import type { Client, InArgs, Transaction, TransactionMode } from "@libsql/client";

// A local SQLite file has one writer at a time, and a statement that finds it locked waits without
// giving this process a chance to go on. A transaction here spans several awaits, so a write from
// elsewhere would freeze the process, and with it the very transaction it waits for. Everything
// else therefore waits for an open transaction to end. This also means that code inside a
// transaction has to use that transaction: a query on the client itself would wait forever.
export function takeTurns(client: Client): Client {
  let open: Promise<void> | null = null;

  async function whenFree<T>(run: () => Promise<T>) {
    while (open) await open;
    return run();
  }

  async function transaction(mode?: TransactionMode): Promise<Transaction> {
    while (open) await open;
    const { promise, resolve } = Promise.withResolvers<void>();
    open = promise;
    const end = () => {
      if (open === promise) open = null;
      resolve();
    };
    try {
      const started = await (mode ? client.transaction(mode) : client.transaction());
      return {
        execute: (statement) => started.execute(statement),
        batch: (statements) => started.batch(statements),
        executeMultiple: (text) => started.executeMultiple(text),
        commit: () => started.commit().finally(end),
        rollback: () => started.rollback().finally(end),
        close: () => {
          try {
            started.close();
          } finally {
            end();
          }
        },
        get closed() {
          return started.closed;
        },
      };
    } catch (error) {
      end();
      throw error;
    }
  }

  return {
    execute: ((statement: string, args?: InArgs) =>
      whenFree(() => client.execute(statement, args))) as Client["execute"],
    batch: (statements, mode) => whenFree(() => client.batch(statements, mode)),
    migrate: (statements) => whenFree(() => client.migrate(statements)),
    executeMultiple: (text) => whenFree(() => client.executeMultiple(text)),
    sync: () => whenFree(() => client.sync()),
    transaction: transaction as Client["transaction"],
    reconnect: () => client.reconnect(),
    close: () => client.close(),
    get closed() {
      return client.closed;
    },
    protocol: client.protocol,
  };
}
