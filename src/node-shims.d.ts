declare module 'node:buffer' {
  export class Buffer {
    readonly [index: number]: number;
    static from(data: Buffer | string): Buffer;
    static concat(chunks: readonly Buffer[]): Buffer;
    readonly length: number;
    toString(encoding?: string): string;
  }
}

declare module 'node:http' {
  import type { Buffer } from 'node:buffer';

  export interface IncomingHttpHeaders {
    [key: string]: string | string[] | undefined;
  }

  export interface IncomingMessage {
    statusCode?: number;
    headers: IncomingHttpHeaders;
    on(event: 'data', listener: (chunk: Buffer) => void): this;
    on(event: 'end', listener: () => void): this;
    on(event: 'error', listener: (error: Error) => void): this;
    destroy(error?: Error): void;
  }

  export interface ClientRequest {
    on(event: 'error', listener: (error: Error) => void): this;
    setTimeout(timeout: number, callback: () => void): this;
    destroy(error?: Error): void;
  }

  export function get(
    url: URL,
    options: { headers: Record<string, string> },
    callback: (response: IncomingMessage) => void,
  ): ClientRequest;
}

declare module 'node:https' {
  import type { ClientRequest, IncomingMessage } from 'node:http';

  export function get(
    url: URL,
    options: { headers: Record<string, string> },
    callback: (response: IncomingMessage) => void,
  ): ClientRequest;
}
