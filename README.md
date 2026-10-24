# Remove=22

> Everybody has a share.
>
> — マイロー・マインダーバインダー
> [キャッチ＝22](https://www.amazon.co.jp/dp/B01CQMK4BY)

Amazon アソシエイトリンクを取り除きます。

## 取り除くもの

- Amazon へのリンク（旧形式の `/exec/obidos/ASIN/<asin>/<tag>/` を含む）
- リダイレクタに埋め込まれた Amazon の URL（パーセントエンコードされたものを含む）
- 本文中の `amzn.to` 短縮リンク（Tampermonkey 5.3.2 以上のみ。最大 3 件。
  Cookie なしの `HEAD` リクエストで、Amazon には送らずに展開）

## 触らないもの

- 編集中の本文（`contenteditable`、`designMode`）のリンク。自分の記事は書き換わらない
- 署名付きのリダイレクタ（Google、Facebook、YouTube）
- URL を識別子として使うサービス（Wayback Machine、archive.today、はてなブックマーク）
- Amazon アソシエイト・セントラル

## インストール

[Tampermonkey](https://www.tampermonkey.net/) か
[Violentmonkey](https://violentmonkey.github.io/) を入れてから、
[remove-22.user.js](https://github.com/oooooooo/remove-22.user.js/raw/main/remove-22.user.js)
を開きます。

## 開発

```sh
pnpm install
pnpm test
pnpm check
```

## ライセンス

[MIT](LICENSE)
