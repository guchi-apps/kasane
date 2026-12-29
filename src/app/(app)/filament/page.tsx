import { redirect } from "next/navigation";

/** フィラメントはプリンターの画面にまとめた。前のURLを開いた人をそちらへ送る */
export default function FilamentPage() {
  redirect("/printer");
}
