import { BlockList, isIP, Socket } from "node:net";
import { lookup } from "node:dns";

const loopback = new BlockList();
loopback.addSubnet("127.0.0.0", 8);
loopback.addAddress("::1", "ipv6");

export function verifiedTls(ssl: unknown) {
  return (
    process.env.NODE_TLS_REJECT_UNAUTHORIZED !== "0" &&
    (ssl === true ||
      (ssl !== null &&
        typeof ssl === "object" &&
        (!("rejectUnauthorized" in ssl) || ssl.rejectUnauthorized === true) &&
        !("checkServerIdentity" in ssl)))
  );
}

// pg passes the parsed TLS settings here. Keep normal DNS and dual-stack
// behavior for verified connections. Plaintext is local development only.
export function postgresSocket(config?: { ssl?: unknown }) {
  const socket = new Socket();
  if (verifiedTls(config?.ssl)) return socket;
  const connect = socket.connect.bind(socket);
  return Object.assign(socket, {
    connect(port: number | string, host?: string) {
      if (typeof port === "string" && port.startsWith("/")) return connect(port);
      const dial = (address: string) => {
        if (socket.destroyed) return;
        const family = isIP(address) === 6 ? "ipv6" : "ipv4";
        if (!isIP(address) || !loopback.check(address, family)) {
          socket.destroy(new Error("PostgreSQL requires verified TLS outside loopback"));
          return;
        }
        connect(Number(port), address);
      };
      if (!host || isIP(host)) queueMicrotask(() => dial(host ?? ""));
      else lookup(host, (error, address) => (error ? socket.destroy(error) : dial(address)));
      return socket;
    },
  });
}
