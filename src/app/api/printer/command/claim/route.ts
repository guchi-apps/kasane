// 収集プログラムが次の指示を受け取る口。ログインの確認から除外しているので、ここでトークンを確かめる。
import { NextResponse, type NextRequest } from "next/server";
import { rejectCommandRequest } from "@/lib/printer/command-auth";
import { commandStore } from "@/lib/printer/server";

export async function POST(request: NextRequest) {
  const rejected = rejectCommandRequest(request);
  if (rejected) return rejected;
  const now = new Date();
  const command = await commandStore.claim(now);
  return NextResponse.json({
    command: command && {
      id: command.id,
      kind: command.kind,
      job_name: command.jobName,
      print_key: command.printKey,
      // 時計のずれに左右されないように、期限は残り秒数で渡す
      expires_in: Math.floor((command.expiresAt.getTime() - now.getTime()) / 1000),
      md5: command.md5,
      size: command.size === null ? null : Number(command.size),
      material: command.material,
    },
  });
}
