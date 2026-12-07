import {useEffect, useEffectEvent, useRef, useState, type RefObject} from 'react';
import {teacherStyleHeaders} from './teacherStyleStorage';

export type Credential = {session_id: string; token: string; title: string};
export type CreatedSession<Snapshot> = {session_id: string; token: string; snapshot: Snapshot};

export const CHAT_SESSION_HISTORY_KEY = 'aiteacher.chat.sessions.v1';

export function readSessionHistory(key: string): Credential[] {
  const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
  return Array.isArray(saved)
    ? saved.filter((item): item is Credential =>
        typeof item?.session_id === 'string' &&
        typeof item?.token === 'string' &&
        typeof item?.title === 'string')
    : [];
}

export function writeSessionHistory(key: string, items: Credential[]) {
  localStorage.setItem(key, JSON.stringify(items));
}

export async function requestClassroom<Result>(
  path: string,
  credential: Pick<Credential, 'token'> | null,
  body?: unknown,
  signal?: AbortSignal,
): Promise<Result> {
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...teacherStyleHeaders(),
      ...(credential ? {Authorization: `Bearer ${credential.token}`} : {}),
    },
    ...(body === undefined ? {} : {body: JSON.stringify(body)}),
    signal,
  });
  const data = await response.json();
  if (!response.ok) {
    throw Object.assign(
      new Error(typeof data?.detail === 'string' ? data.detail : '请求没有完成，请重试。'),
      {status: response.status},
    );
  }
  return data;
}

function sessionPath(credential: Credential) {
  return `/api/sessions/${encodeURIComponent(credential.session_id)}`;
}

export async function fetchClassroomSnapshot<Snapshot>(credential: Credential, signal?: AbortSignal) {
  const {snapshot} = await requestClassroom<{snapshot: Snapshot}>(sessionPath(credential), credential, undefined, signal);
  return snapshot;
}

export async function sendClassroomEvent<Snapshot>(
  credential: Credential,
  revision: number,
  type: string,
  payload: unknown,
) {
  const {snapshot} = await requestClassroom<{snapshot: Snapshot}>(`${sessionPath(credential)}/events`, credential, {
    expected_revision: revision,
    idempotency_key: crypto.randomUUID(),
    type,
    payload,
  });
  return snapshot;
}

export function useClassroomSession<Snapshot extends {revision: number}>() {
  const [credential, setCredential] = useState<Credential | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const credentialRef = useRef<Credential | null>(null);
  const revision = useRef(-1);

  function selectCredential(next: Credential | null) {
    credentialRef.current = next;
    revision.current = -1;
    setCredential(next);
    setSnapshot(null);
  }

  function acceptSnapshot(next: Snapshot, source: Credential) {
    if (credentialRef.current !== source || next.revision < revision.current) {
      return false;
    }
    revision.current = next.revision;
    setSnapshot(next);
    return true;
  }

  return {credential, credentialRef, snapshot, selectCredential, acceptSnapshot};
}

export function useClassroomPolling<Snapshot>(
  credential: Credential | null,
  working: boolean | undefined,
  locked: RefObject<boolean>,
  onSnapshot: (snapshot: Snapshot, source: Credential) => void,
  onError: (source: Credential) => void,
) {
  const accept = useEffectEvent(onSnapshot);
  const reportError = useEffectEvent(onError);

  useEffect(() => {
    if (!credential || !working) return;
    const source = credential;
    const controller = new AbortController();
    const interval = 1200;
    let timer = window.setTimeout(poll, interval);

    async function poll() {
      if (!locked.current) {
        try {
          const snapshot = await fetchClassroomSnapshot<Snapshot>(source, controller.signal);
          if (!controller.signal.aborted) accept(snapshot, source);
        } catch {
          if (!controller.signal.aborted) reportError(source);
        }
      }
      if (!controller.signal.aborted) timer = window.setTimeout(poll, interval);
    }

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [credential, working, locked]);
}
