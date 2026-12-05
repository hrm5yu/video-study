// コードに日本語（CJK）の文字が残っていないか調べる。node scripts/check-i18n.ts で実行する。
// 画面に出す文字列は src/messages/ のカタログに置く。コメントは対象外。
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}　-〿＀-￯]/u;

// 保存済みデータと互換を保つために日本語のまま持つ値。ファイルごとに、取り除く文字列を明示する。
const allowed: Record<string, string[]> = {
  // 言語の切り替えには、それぞれの言語で書いた名前を出す。
  'src/i18n.ts': ['日本語', '简体中文', '繁體中文', '한국어'],
  'src/model.ts': [
    '未着手', '視聴中', '整理中', '実践中', '完了', '復習待ち', '未完了',
    '動画ノート', 'アイデア', '実践課題',
  ],
};

/** `//` と `/* *\/` のコメントを、行数を保ったまま空白にする。文字列の中の `//` は残す。 */
function stripComments(source: string) {
  let out = '';
  let quote = '';
  for (let i = 0; i < source.length; i++) {
    const ch = source[i], next = source[i + 1];
    if (quote) {
      out += ch;
      if (ch === '\\') { out += next ?? ''; i++; }
      else if (ch === quote) quote = '';
      else if (ch === '\n' && quote !== '`') quote = '';
    } else if (ch === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') i++;
      out += '\n';
    } else if (ch === '/' && next === '*') {
      const end = source.indexOf('*/', i + 2);
      const stop = end < 0 ? source.length : end + 2;
      out += source.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop - 1;
    } else {
      if (ch === '"' || ch === "'" || ch === '`') quote = ch;
      out += ch;
    }
  }
  return out;
}

const files = execFileSync('git', ['ls-files', '*.ts', '*.tsx'], {encoding: 'utf8'}).split('\n')
  .filter(file => file && !file.startsWith('src/messages/') && !file.startsWith('db/migrations/') && file !== 'scripts/check-i18n.ts');

const found: string[] = [];
for (const file of files) {
  let code = stripComments(readFileSync(file, 'utf8'));
  for (const text of [...allowed[file] ?? []].sort((a, b) => b.length - a.length)) code = code.replaceAll(text, '');
  code.split('\n').forEach((line, index) => {
    if (cjk.test(line)) found.push(`${file}:${index + 1}: ${line.trim()}`);
  });
}

if (found.length) {
  console.error(`日本語の文字がコードに残っています（${found.length} 行）。src/messages/ のカタログに移してください。`);
  console.error(found.join('\n'));
  process.exit(1);
}
console.log(`ok: ${files.length} ファイルに日本語の文字はありません。`);
