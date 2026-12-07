// @solana/web3.js expects a global Buffer in the browser. Imported first by AppRoot (the landing page doesn't need it).
import { Buffer } from "buffer";

(globalThis as unknown as { Buffer: typeof Buffer }).Buffer ??= Buffer;
