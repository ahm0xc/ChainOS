import type { PluginNet } from "./plugins/contract.ts";

export const noNet: PluginNet = {
  connect: () => Promise.reject(new Error("This test does not open connections.")),
};
