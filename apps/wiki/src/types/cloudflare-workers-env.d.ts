declare module 'cloudflare:workers' {
  export const env: Readonly<{
    ASSETS: Readonly<{
      fetch(input: Request): Promise<Response>;
    }>;
    SharedFeedActor: import('../modules/notifications/server/contracts').NotificationNamespace<import('../modules/notifications/server/contracts').FeedRpc>;
    InboxActor: Readonly<{
      idFromName(name: string): { toString(): string };
      idFromString(id: string): { toString(): string };
      get(id: { toString(): string }): import('../modules/notifications/server/contracts').InboxRpc;
    }>;
    NotificationActor: import('../modules/notifications/server/contracts').NotificationNamespace<import('../modules/notifications/server/contracts').NotificationRpc>;
  }>;
}
