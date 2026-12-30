# データ構造・今後の連携

ブラウザー内の保存先はIndexedDBのhaishin-player-library（DB version 1）。
metaストアのdatabaseキーに名簿JSON、photosストアにidとBlobを保存します。
既存の試合用localStorageキー、ルームID、MQTT通信には触れません。

JSON形式はformat=haishin-player-database、version=1です。
- revision：更新競合を防ぐ保存番号
- updatedAt：保存日時（ISO 8601）
- statsLabel：ゴール数の集計対象
- teams：id / name / shortName / color
- players：id / teamId / number / name / position / year / highSchool / goals / starter / photo
- photo：未登録時null、登録時はtype / size / name（元のファイル名）

写真Blobのキーは選手idです。背番号や氏名を変更しても写真との関連は維持されます。
写真を更新・削除するときは、プロフィールと写真を同じreadwriteトランザクションで保存します。
別タブの保存番号が進んでいれば保存を中止し、古い内容で上書きしません。

ZIPの構造：
  database.json
  photos/選手ID.png（またはjpg、webp）
JSONには画像データを埋め込みません。写真のパスは選手idとMIME typeから決定します。
ユーザーが付けたファイル名をパスとして使用しません。
バックアップ復元は全レコード・参照・写真のサイズと画像形式を確認してから一括で保存します。

試合用の出力は従来のhaishin-roster version 1です。
追加情報は落とし、チーム名・略称・カラー・選手ID・背番号・氏名・位置・先発区分を出力します。
選手IDを保つことで、次の段階で試合用名簿とプロフィールを結び付けられます。

将来、表示側では選手IDから写真・プロフィールを解決する層を追加する想定です。
写真の公開URL、試合用画像パッケージ、通信による配信など、受け渡しの方式は未実装です。
今回の登録基盤は表示レイアウトに依存させていません。
