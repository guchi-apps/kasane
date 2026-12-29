// Googleドライブの読み取り。**ドライブへは書き込まない**: 権限は drive.readonly で、
// ドライブのAPIは GET だけを呼ぶ（POST はアクセストークンの取得だけ）。
// エラーの文言は画面とログへ出るため、フォルダID・ファイルID・メールアドレスを含めない。
import { createSign } from "node:crypto";
import type { DriveEntry } from "./plan-import.ts";

const SCOPE = "https://www.googleapis.com/auth/drive.readonly";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API_URL = "https://www.googleapis.com/drive/v3/files";
const FOLDER_TYPE = "application/vnd.google-apps.folder";

export class DriveError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.status = status;
  }
}

export type DriveConfig = { email: string; privateKey: string; folderId: string };

/** GOOGLE_SERVICE_ACCOUNT_KEY は鍵ファイル（JSON）をbase64の1行にしたもの。 */
export function readDriveConfig(
  env: Record<string, string | undefined> = process.env,
): DriveConfig | null {
  const encoded = env.GOOGLE_SERVICE_ACCOUNT_KEY?.trim();
  const folderId = env.DRIVE_FOLDER_ID?.trim();
  if (!encoded || !folderId) return null;
  try {
    const key = JSON.parse(Buffer.from(encoded, "base64").toString("utf8"));
    if (typeof key.client_email !== "string" || typeof key.private_key !== "string") return null;
    return { email: key.client_email, privateKey: key.private_key, folderId };
  } catch {
    return null;
  }
}

async function request(url: string, init: RequestInit): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(30_000) });
    if (response.ok) return response;
    if (attempt >= 3 || (response.status !== 429 && response.status < 500)) {
      throw new DriveError(`Googleドライブの読み取りに失敗しました（HTTP ${response.status}）`, response.status);
    }
    await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
  }
}

async function fetchAccessToken({ email, privateKey }: DriveConfig): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({
    iss: email,
    scope: SCOPE,
    aud: TOKEN_URL,
    iat: now,
    exp: now + 3600,
  })}`;
  const signature = createSign("RSA-SHA256").update(unsigned).sign(privateKey, "base64url");
  const response = await request(TOKEN_URL, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsigned}.${signature}`,
    }),
  });
  return (await response.json()).access_token;
}

export type DriveSource = {
  list(): Promise<DriveEntry[]>;
  read(driveFileId: string, start: number, end: number): Promise<Buffer>;
  /** 1ファイルの現在の md5 とサイズ */
  stat(driveFileId: string): Promise<{ md5: string | null; size: number }>;
  /** ファイル全体を、メモリに溜めずに流すための応答 */
  download(driveFileId: string, signal?: AbortSignal): Promise<Response>;
};

type DriveFile = {
  id: string;
  name: string;
  mimeType: string;
  md5Checksum?: string;
  size?: string;
  createdTime?: string;
  modifiedTime?: string;
  trashed?: boolean;
  properties?: Record<string, string>;
};

export function createDriveSource(config: DriveConfig): DriveSource {
  let token: Promise<string> | undefined;
  const get = async (url: string, headers: Record<string, string> = {}, signal?: AbortSignal) => {
    token ??= fetchAccessToken(config);
    return request(url, { headers: { ...headers, authorization: `Bearer ${await token}` }, signal });
  };

  return {
    async list() {
      // フォルダが読めないまま一覧が空で返ると、全ファイルを「見つからない」にしてしまうので先に確かめる
      const root: DriveFile = await (
        await get(
          `${API_URL}/${encodeURIComponent(config.folderId)}?supportsAllDrives=true&fields=id,mimeType,trashed`,
        )
      ).json();
      if (root.mimeType !== FOLDER_TYPE || root.trashed) {
        throw new DriveError("取り込み対象のフォルダが読めません");
      }

      const entries: DriveEntry[] = [];
      const folders = [{ id: config.folderId, segments: [] as string[] }];
      const visited = new Set<string>();
      for (let index = 0; index < folders.length; index++) {
        const folder = folders[index];
        if (visited.has(folder.id)) continue;
        visited.add(folder.id);
        let pageToken: string | undefined;
        do {
          const params = new URLSearchParams({
            q: `'${folder.id.replaceAll("'", "\\'")}' in parents and trashed = false`,
            fields:
              "nextPageToken,incompleteSearch,files(id,name,mimeType,md5Checksum,size,createdTime,modifiedTime,properties)",
            pageSize: "1000",
            supportsAllDrives: "true",
            includeItemsFromAllDrives: "true",
          });
          if (pageToken) params.set("pageToken", pageToken);
          const page: { files: DriveFile[]; nextPageToken?: string; incompleteSearch?: boolean } =
            await (await get(`${API_URL}?${params}`)).json();
          if (page.incompleteSearch) throw new DriveError("Googleドライブの一覧が揃いませんでした");
          for (const file of page.files) {
            // sekiso がスライスして置いた結果は、作品のファイルにしない（`slicer/drive.py` が付ける印）
            if (file.properties?.sekisoSlice) continue;
            const segments = [...folder.segments, file.name];
            if (file.mimeType === FOLDER_TYPE) {
              folders.push({ id: file.id, segments });
            } else {
              entries.push({
                driveFileId: file.id,
                segments,
                md5: file.md5Checksum ?? null,
                size: Number(file.size ?? 0),
                createdAt: file.createdTime ? new Date(file.createdTime) : null,
                modifiedAt: new Date(file.modifiedTime ?? 0),
              });
            }
          }
          pageToken = page.nextPageToken;
        } while (pageToken);
      }
      return entries;
    },

    async read(driveFileId, start, end) {
      const response = await get(
        `${API_URL}/${encodeURIComponent(driveFileId)}?alt=media&supportsAllDrives=true`,
        { range: `bytes=${start}-${end}` },
      );
      // 範囲指定が無視されて全体が返った場合は、受け取らずに失敗にする
      if (response.status !== 206 && start > 0) {
        await response.body?.cancel();
        throw new DriveError("Googleドライブが部分取得に応じませんでした");
      }
      return Buffer.from(await response.arrayBuffer());
    },

    async stat(driveFileId) {
      const file: DriveFile = await (
        await get(`${API_URL}/${encodeURIComponent(driveFileId)}?supportsAllDrives=true&fields=md5Checksum,size,trashed`)
      ).json();
      if (file.trashed) throw new DriveError("Googleドライブでゴミ箱に移されています", 410);
      return { md5: file.md5Checksum ?? null, size: Number(file.size ?? 0) };
    },

    async download(driveFileId, signal) {
      // 時間切れは応答が返るまでに限る。本文は大きいファイルだと30秒を超えうる
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 30_000);
      try {
        return await get(
          `${API_URL}/${encodeURIComponent(driveFileId)}?alt=media&supportsAllDrives=true`,
          {},
          signal ? AbortSignal.any([signal, controller.signal]) : controller.signal,
        );
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
