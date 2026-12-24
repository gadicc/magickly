// The real app uses Next's webpack browser polyfills for the existing Pug stack.
// Give the standalone esbuild worker proof the same process shim.
import process from "next/dist/build/polyfills/process";

export { process };
