# Remove=22

> Everybody has a share.
>
> — マイロー・マインダーバインダー
> [キャッチ＝22](https://www.amazon.co.jp/dp/B01CQMK4BY)

Amazon アソシエイトの tag（`-22`）と、代表的な追跡パラメータを、
ページ上のリンクと開いているページの URL から取り除きます。
`sjv.io` のアフィリエイトリンクは、Google 検索に差し替えます。

## 取り除くもの

### Amazon アソシエイトの tag（`-22` で終わるものだけ）

- Amazon へのリンクの `tag=…-22`（旧形式の `/exec/obidos/ASIN/<asin>/<tag>/` を含む）
- リダイレクタに埋め込まれた Amazon の URL（パーセントエンコードされたものを含む）
- 本文中の `amzn.to` 短縮リンク（Tampermonkey 5.3.2 以上のみ。最大 3 件。
  Cookie なしの `HEAD` リクエストで、Amazon には送らずに展開）

### 追跡パラメータ（すべてのリンクとページ URL から）

- `utm_*`（`utm_source`、`utm_medium` など）
- 主な広告のクリック ID：`fbclid`、`gclid`、`dclid`、`gbraid`、`wbraid`、
  `msclkid`、`ttclid`、`twclid`、`yclid`、`srsltid`
- `shem`（公式の説明はないが、無関係な多くのサイトの URL に付いている）
- リダイレクタに埋め込まれた URL の中のものも取り除く

追跡パラメータがないと壊れるサイト（Plex、Google マップなど）では、追跡パラメータを残します。
一覧は [AdGuard URL Tracking filter](https://github.com/AdguardTeam/AdguardFilters/tree/master/TrackParamFilter/sections)
の例外から取っています。これらのサイトでも、`-22` の tag は取り除きます。

### `sjv.io` のアフィリエイトリンク（Google 検索に差し替え）

- `https://<店名>.sjv.io/…` へのリンクを、「店名 リンクのテキスト」を Google 検索するリンクに差し替える
- 店名はサブドメインから取り、末尾の `inc` を除く（`humblebundleinc` は `humblebundle`）
- 画像だけのリンクなど、テキストのないリンクは差し替えない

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

[GNU AGPL v3.0 以降](LICENSE)（`AGPL-3.0-or-later`）
