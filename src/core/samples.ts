// S3 の比較に使う架空のサンプル（K-8：架空の業務文章だけを使う）。
// それぞれ、分岐・合流・差し戻しのどれかを必ず含む。expect は「その構造が図に出たか」を見るための目安。

export type Expectation = {
  /** 分岐（xorGateway）が 1 つ以上ある */
  branch: boolean;
  /** 2 本以上のフローが入る要素（合流）がある */
  merge: boolean;
  /** 戻りのフロー（差し戻し）がある */
  loop: boolean;
};

export type BenchSample = { id: string; name: string; text: string; expect: Expectation };

export const BENCH_SAMPLES: BenchSample[] = [
  {
    id: "branch",
    name: "分岐あり（問い合わせ対応）",
    text:
      "お客様から問い合わせのメールが届くと、受付担当が内容を確認する。料金に関する質問であれば、受付担当がその場で回答して対応を終える。製品の不具合に関する問い合わせであれば、受付担当が技術担当へ引き継ぎ、技術担当が原因を調べてお客様へ回答する。",
    expect: { branch: true, merge: false, loop: false },
  },
  {
    id: "merge",
    name: "合流あり（備品の購入）",
    text:
      "社員が備品の購入申請を出す。金額が 3 万円以上の場合は部長が承認し、3 万円未満の場合は課長が承認する。どちらの場合も、承認されたら総務担当が発注する。備品が届いたら、総務担当が申請した社員へ受け取りの連絡をする。",
    expect: { branch: true, merge: true, loop: false },
  },
  {
    id: "loop",
    name: "差し戻しあり（経費の精算）",
    text:
      "社員が経費の精算書を提出すると、経理担当が領収書と金額を確認する。不備がある場合、経理担当は精算書を社員へ差し戻し、社員が修正して再提出する。不備がない場合、経理担当が支払いの手続きをして、社員へ振込の予定日を知らせる。",
    expect: { branch: true, merge: false, loop: true },
  },
];
