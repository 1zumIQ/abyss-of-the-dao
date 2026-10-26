declare module 'cloudflare:workers' {
  export const env: Readonly<{
    ASSETS: Readonly<{
      fetch(input: Request): Promise<Response>;
    }>;
    SharedFeedActor: import('@daoyuan/notifications/server').NotificationNamespace<import('@daoyuan/notifications/server').FeedRpc>;
    InboxActor: Readonly<{
      idFromName(name: string): { toString(): string };
      idFromString(id: string): { toString(): string };
      get(id: { toString(): string }): import('@daoyuan/notifications/server').InboxRpc;
    }>;
    NotificationActor: import('@daoyuan/notifications/server').NotificationNamespace<import('@daoyuan/notifications/server').NotificationRpc>;
  }>;
}
