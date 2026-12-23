declare module 'libheif-js/libheif-wasm/libheif.js' {
  interface HeifImage {
    get_width(): number;
    get_height(): number;
    is_primary?(): boolean;
    display(target: ImageData, done: (result: ImageData | null) => void): void;
    free(): void;
  }
  interface HeifLibrary {
    ready?: Promise<unknown>;
    HeifDecoder: new () => { decode(bytes: Uint8Array): HeifImage[]; decoder?: { delete?(): void } };
  }
  export default function createHeif(options: { wasmBinary: Uint8Array }): HeifLibrary;
}
