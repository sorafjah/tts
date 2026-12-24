# ぴよよみあげ

日本語の文章を、ブラウザの中だけで声に出して読み上げるアプリ。
[chibi-runtime](https://github.com/simulacra-inc/chibi-runtime)（chibi-tts + chibi-yomi）を使っています。

- スマホ基本、タブレット・PCでも使えます
- 文章は外部に送られません（最初の1回だけ声のデータ約10MBをこのサイトの models/ から取得して端末に保存）
- 声は「やまと」「みお」「ささやき」「おねえさん」、はやさは3段階、WAV保存つき
- 「ささやき」「おねえさん」は追加学習モデル（public/models/、選んだときに読み込み）

## 開発

```sh
npm install
npm run dev     # 開発サーバー
npm run build   # dist/ に出力
```

クレジットは THIRD-PARTY-NOTICES.md を見てください。
