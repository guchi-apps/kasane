/** 手で登録する印刷の日の欄。空にできる（iPhoneの日付の選択には、空に戻す操作が無いことがある） */
export function PrintDateInput({ value, onChange, today }: { value: string; onChange: (value: string) => void; today: string }) {
  return (
    <div>
      <div className="flex min-h-8 items-center justify-between gap-2">
        <label htmlFor="print-date">印刷日（任意）</label>
        {value && (
          <button type="button" onClick={() => onChange("")} className="min-h-8 text-xs font-normal text-slate-700 underline">
            日付を消す
          </button>
        )}
      </div>
      <input
        id="print-date"
        type="date"
        name="date"
        min="2000-01-01"
        max={today}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 block h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base font-normal"
      />
      {!value && <p className="mt-1 text-xs font-normal text-slate-600">空のままにすると、日付の指定なしになります。</p>}
    </div>
  );
}
