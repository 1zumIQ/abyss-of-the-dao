import 'server-only';

import type { FeedRpc, InboxRpc } from '../contracts';

/** A notification discovery or owner Actor stub as the backend calls it. */
type NotificationActorStub = Readonly<{
  fetch(request: Request): Promise<Response>;
}>;

type NotificationDiscoveryStub = NotificationActorStub & Readonly<{
  upsert(input: unknown): Promise<unknown>;
  remove(input: unknown): Promise<unknown>;
  changed(): Promise<unknown>;
}>;

type NotificationInboxStub = NotificationDiscoveryStub & Readonly<{
  readStage(notificationId: string): Promise<unknown>;
  acknowledge(input: unknown): Promise<unknown>;
  dismiss(input: unknown): Promise<unknown>;
}>;

/**
 * The Actor namespaces the notification backend reaches. The deploying
 * Worker's generated environment satisfies it with its registered classes.
 */
export type NotificationActorEnvironment = Readonly<{
  SharedFeedActor: Readonly<{ getByName(name: string): NotificationDiscoveryStub & FeedRpc }>;
  InboxActor: Readonly<{
    idFromName(name: string): DurableObjectId;
    idFromString(id: string): DurableObjectId;
    get(id: DurableObjectId): NotificationInboxStub & InboxRpc;
  }>;
  NotificationActor: Readonly<{
    idFromName(name: string): DurableObjectId;
    getByName(name: string): NotificationActorStub;
  }>;
}>;
