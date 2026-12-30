import { Bone, CARD, Loading } from "../skeleton";

export default function SettingsLoading() {
  return (
    <Loading>
      <div className="mx-auto max-w-3xl">
        <p className="page-title">設定</p>
        {["アカウント", "通知", "画面からのスライス", "ドライブの取り込み", "印刷した物の写真", "更新履歴"].map((title) => (
          <div key={title} className={`mt-6 ${CARD}`}>
            <p className="font-semibold">{title}</p>
            <Bone className="h-4 w-3/5" />
            <Bone className="h-4 w-4/5" />
          </div>
        ))}
      </div>
    </Loading>
  );
}
