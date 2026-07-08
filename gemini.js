(function() {
/**
 * Personal Mind Keep - Gemini API & Auto Tagging Utilities
 */

const db = window.mindKeepDb;

/**
 * ローカルルールベースによる簡易自動タグ生成 (APIキーがない場合やエラー時のフォールバック)
 * @param {string} content 
 * @returns {string[]}
 */
function generateLocalTags(content) {
  if (!content) return [];
  
  const tags = new Set();
  const text = content.toLowerCase();

  // キーワードマッピング
  const rules = [
    { keys: ['プログラミング', '開発', 'コード', 'coding', 'github', 'python', 'javascript', 'html', 'css', 'react', 'vue', 'api', '実装'], tag: '技術・開発' },
    { keys: ['読書', '本', '書籍', '小説', 'ライトノベル', 'マンガ', '漫画', 'book', 'ライブラリ'], tag: '読書・本' },
    { keys: ['映画', 'アニメ', 'ドラマ', 'youtube', 'ネットフリックス', 'netflix', '動画', '鑑賞'], tag: 'エンタメ・映像' },
    { keys: ['音楽', '曲', '歌', 'ライブ', 'フェス', 'バンド', 'music', 'ボカロ'], tag: '音楽' },
    { keys: ['ゲーム', 'game', 'switch', 'ps5', 'steam', 'アプリ', '攻略'], tag: 'ゲーム' },
    { keys: ['料理', '自炊', 'レシピ', 'ご飯', '食べ歩き', 'グルメ', 'カフェ', 'スイーツ', 'おいしい'], tag: '料理・グルメ' },
    { keys: ['旅行', '観光', '温泉', 'ホテル', 'ドライブ', 'お出かけ', '旅'], tag: '旅行・お出かけ' },
    { keys: ['仕事', 'タスク', 'ビジネス', '会議', 'ミーティング', 'キャリア', '就活', '勉強', '学習'], tag: '仕事・学習' },
    { keys: ['運動', 'ジム', '筋トレ', 'ランニング', 'ヨガ', 'スポーツ', '健康', 'ダイエット'], tag: '健康・スポーツ' },
    { keys: ['考え', '思考', '人生', '哲学', '日記', 'つぶやき', '感情', 'メモ', 'ひらめき', 'アイデア'], tag: '思考・アイデア' },
    { keys: ['デザイン', 'イラスト', 'アート', '美術', '創作', '手芸'], tag: '創作・アート' },
    { keys: ['ガジェット', 'スマホ', 'pc', 'キーボード', '家電', '購入', 'レビュー'], tag: 'ガジェット・物欲' }
  ];

  // キーワード検出
  rules.forEach(rule => {
    const matched = rule.keys.some(key => text.includes(key));
    if (matched) {
      tags.add(rule.tag);
    }
  });

  // URLが含まれている場合のタグ
  if (content.includes('http://') || content.includes('https://')) {
    tags.add('ブックマーク');
  }

  // 1文字以上のハッシュタグっぽい単語を抽出 (#タグ)
  const hashTagRegex = /#([^\s#]+)/g;
  let match;
  while ((match = hashTagRegex.exec(content)) !== null) {
    if (match[1].trim()) {
      tags.add(match[1].trim());
    }
  }

  // タグが何もない場合のデフォルト
  if (tags.size === 0) {
    tags.add('一般');
  }

  return Array.from(tags).slice(0, 5); // 最大5つ
}

/**
 * Gemini APIを使用してメモに対するタグを生成
 * @param {string} content 
 * @returns {Promise<string[]>}
 */
async function generateAiTags(content) {
  const apiKey = await db.getSetting('gemini_api_key');
  
  // APIキーがない場合はローカルフォールバック
  if (!apiKey) {
    console.log('Gemini API key is not set. Using local tagging.');
    return generateLocalTags(content);
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`;
  
  const prompt = `
以下のメモ内容を分析し、振り返りや検索に役立つ日本語のカテゴリタグ（名詞、短め、最大5個）をJSON形式で生成してください。
返されるJSONのキーは必ず "tags" （配列形式）にしてください。不要な説明やMarkdownの装飾は一切省き、有効なJSONオブジェクトのみを返してください。

メモ内容:
"${content}"
`;

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        contents: [{
          parts: [{
            text: prompt
          }]
        }],
        generationConfig: {
          responseMimeType: 'application/json'
        }
      })
    });

    if (!response.ok) {
      throw new Error(`API error: ${response.status} ${response.statusText}`);
    }

    const data = await response.json();
    const responseText = data.candidates[0].content.parts[0].text;
    const parsed = JSON.parse(responseText.trim());
    
    if (parsed && Array.isArray(parsed.tags)) {
      // 空文字や重複を排除
      return [...new Set(parsed.tags.map(t => t.trim()).filter(Boolean))].slice(0, 5);
    }
    
    return generateLocalTags(content);
  } catch (error) {
    console.error('Gemini API auto-tagging failed, falling back to local:', error);
    return generateLocalTags(content);
  }
}

/**
 * 保存されている全メモから、Gemini相談用の前提条件プロファイルを自動生成
 * @returns {Promise<string>} Markdown形式のプロファイル
 */
async function generateProfileText() {
  const notes = await db.getAllNotes();
  
  if (notes.length === 0) {
    return `### Gemini相談用前提条件プロファイル\n\nまだメモが登録されていません。普段考えていることや趣味、気になるリンクなどをメモに登録すると、ここにあなただけのプロファイルが自動生成されます。`;
  }

  // メモを整理
  const allTags = new Set();
  const notesTextList = [];
  
  notes.forEach(note => {
    note.tags.forEach(t => allTags.add(t));
    const dateStr = new Date(note.createdAt).toLocaleDateString('ja-JP');
    notesTextList.push(`- [${dateStr}] [タグ: ${note.tags.join(', ')}] ${note.content}`);
  });

  const apiKey = await db.getSetting('gemini_api_key');
  
  // APIキーがない場合のローカル要約フォールバック
  if (!apiKey) {
    return generateLocalProfile(notes, Array.from(allTags));
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`;

  const prompt = `
あなたは優秀な自己分析・AIコンサルタントです。
以下はユーザーが日々の趣味趣向、考え、タスク、気になったことなどを記録したメモの一覧です。
これらのメモを多角的に分析し、ユーザーが今後AI（あなたなど）と対話する際に「前提条件（システムプロンプトや前提知識）」としてコピー＆ペーストして渡せる、非常に洗練された「ユーザープロファイル（前提知識）」をMarkdown形式で作成してください。

【構成案】
1. **ユーザーの概要** (どのような人物か、ライフスタイル、全体像の要約)
2. **興味・関心のある領域** (趣味、技術、ライフワークなど、分類と分析)
3. **思考の傾向・思考スタイル** (どのようなアプローチで考えるか、大事にしている価値観)
4. **AIにアドバイスを求める際の期待値** (どのような回答を好みそうか、どのような役割をAIに期待するか)

ユーザーのメモデータ:
${notesTextList.join('\n')}
`;

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        contents: [{
          parts: [{
            text: prompt
          }]
        }]
      })
    });

    if (!response.ok) {
      throw new Error(`API error: ${response.status} ${response.statusText}`);
    }

    const data = await response.json();
    return data.candidates[0].content.parts[0].text;
  } catch (error) {
    console.error('Gemini API profile generation failed, falling back to local:', error);
    return generateLocalProfile(notes, Array.from(allTags)) + `\n\n*(注: Gemini APIの呼び出しに失敗したため、ローカルでルールベース生成したプロフィールを表示しています。APIキーと通信状態を確認してください。)*`;
  }
}

/**
 * ローカルでメモ一覧を整理するルールベースのプロファイル生成 (APIなしフォールバック)
 */
function generateLocalProfile(notes, tags) {
  // タグごとにメモを分類
  const tagCategories = {};
  tags.forEach(t => tagCategories[t] = []);
  
  notes.forEach(note => {
    note.tags.forEach(t => {
      if (tagCategories[t]) {
        tagCategories[t].push(note.content);
      }
    });
  });

  let text = `# Gemini相談用 前提条件プロファイル (ローカル生成版)\n\n`;
  text += `ユーザーが記録したメモをもとに、現在の興味・関心や思考パターンを整理したプロファイルです。GeminiなどのAIへ相談する際の前提条件としてコピーしてご利用ください。\n\n`;
  
  text += `## 1. ユーザーの関心カテゴリ分布\n`;
  Object.keys(tagCategories).forEach(tag => {
    const count = tagCategories[tag].length;
    text += `- **${tag}** (${count}件の関連メモ)\n`;
  });
  text += `\n`;

  text += `## 2. 収集された主なメモ・関心事の一覧\n`;
  Object.keys(tagCategories).forEach(tag => {
    if (tagCategories[tag].length > 0) {
      text += `### ■ ${tag} 関連のメモ\n`;
      // 最新の3件だけ表示して要約代わりにする
      tagCategories[tag].slice(0, 4).forEach(content => {
        // 短くトリミング
        const trimmed = content.length > 80 ? content.substring(0, 80) + '...' : content;
        text += `- ${trimmed}\n`;
      });
      if (tagCategories[tag].length > 4) {
        text += `- *(他 ${tagCategories[tag].length - 4} 件のメモ)*\n`;
      }
      text += `\n`;
    }
  });

  text += `## 3. AIに相談する際のお願い (推奨設定)\n`;
  text += `- ユーザーは上記の興味関心を持っており、これらを踏まえた回答を求めています。\n`;
  text += `- 具体的な技術や趣味に関する質問の際は、これらのコンテキストと背景を考慮した回答を作成してください。\n`;

  return text;
}

// グローバルオブジェクトに公開
window.mindKeepGemini = {
  generateLocalTags,
  generateAiTags,
  generateProfileText
};
})();

