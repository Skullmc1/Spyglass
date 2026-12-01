import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import WebSocket from "ws";
import {
  LensMethod,
  LensMethodMap,
  LensParams,
  LensResult,
  PROTOCOL_VERSION,
  RpcEvent,
  RpcEventSchema,
  RpcResponseSchema,
} from "@spyglass/protocol";

interface PendingCall {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

export class LensRpcError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(`[${code}] ${message}`);
    this.name = "LensRpcError";
  }
}

export class LensRpcClient extends EventEmitter {
  private ws: WebSocket | null = null;
  private readonly pending = new Map<string, PendingCall>();

  constructor(private readonly url: string) {
    super();
  }

  get connected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  async connect(timeoutMs = 15_000): Promise<void> {
    if (this.connected) return;
    const deadline = Date.now() + timeoutMs;

    let lastErr: Error | null = null;
    while (Date.now() < deadline) {
      try {
        await this.tryOpenOnce(Math.min(2_000, Math.max(250, deadline - Date.now())));
        return;
      } catch (err) {
        lastErr = err instanceof Error ? err : new Error(String(err));
        await new Promise((r) => setTimeout(r, 300));
      }
    }
    throw new Error(`Failed to connect to Spyglass Lens at ${this.url}: ${lastErr?.message ?? "timeout"}`);
  }

  private tryOpenOnce(timeoutMs: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url);
      const timer = setTimeout(() => {
        ws.terminate();
        reject(new Error("WebSocket connect timeout"));
      }, timeoutMs);

      ws.once("open", () => {
        clearTimeout(timer);
        this.ws = ws;
        this.attachHandlers(ws);
        resolve();
      });

      ws.once("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
  }

  private attachHandlers(ws: WebSocket): void {
    ws.on("message", (raw) => {
      let json: unknown;
      try {
        json = JSON.parse(raw.toString("utf8"));
      } catch {
        return;
      }

      const evParsed = RpcEventSchema.safeParse(json);
      if (evParsed.success) {
        this.emit("event", evParsed.data);
        this.emit(`event:${evParsed.data.event}`, evParsed.data);
        return;
      }

      const resParsed = RpcResponseSchema.safeParse(json);
      if (!resParsed.success) return;

      const msg = resParsed.data;
      const call = this.pending.get(msg.id);
      if (!call) return;
      this.pending.delete(msg.id);
      clearTimeout(call.timer);

      if (msg.ok) {
        call.resolve(msg.result);
      } else {
        call.reject(new LensRpcError(msg.error.code, msg.error.message, msg.error.details));
      }
    });

    ws.on("close", () => {
      for (const [id, call] of this.pending) {
        clearTimeout(call.timer);
        call.reject(new Error("Lens WebSocket closed before response"));
        this.pending.delete(id);
      }
      this.ws = null;
      this.emit("close");
    });
  }

  async call<M extends LensMethod>(
    method: M,
    params: LensParams<M>,
    timeoutMs = 30_000,
  ): Promise<LensResult<M>> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error("LensRpcClient is not connected");
    }
    const spec = LensMethodMap[method];
    const parsedParams = spec.params.parse(params);
    const id = crypto.randomUUID();

    const rawResult = await new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`RPC "${method}" timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pending.set(id, { resolve, reject, timer });
      this.ws!.send(
        JSON.stringify({
          id,
          protocolVersion: PROTOCOL_VERSION,
          method,
          params: parsedParams,
        }),
        (err) => {
          if (err) {
            clearTimeout(timer);
            this.pending.delete(id);
            reject(err);
          }
        },
      );
    });

    return spec.result.parse(rawResult) as LensResult<M>;
  }

  waitForEvent(
    eventName: RpcEvent["event"],
    timeoutMs = 15_000,
    predicate?: (ev: RpcEvent) => boolean,
  ): Promise<RpcEvent> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.off(`event:${eventName}`, onEvent);
        reject(new Error(`Timed out waiting for Lens event "${eventName}"`));
      }, timeoutMs);

      const onEvent = (ev: RpcEvent) => {
        if (!predicate || predicate(ev)) {
          clearTimeout(timer);
          this.off(`event:${eventName}`, onEvent);
          resolve(ev);
        }
      };
      this.on(`event:${eventName}`, onEvent);
    });
  }

  close(): void {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
