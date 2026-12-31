'use strict';
// Ver.6.47: the ONE table that turns error codes into Japanese guidance for players (audit 2026-12-31, 4-3).
// Display only: callers keep their own control flow (retry, lock, resync) and still look at e.message themselves.
//  - The original code/message always goes to the console; the screen shows the guidance only.
//  - A message that is already Japanese was written for players, so it is shown as it is.
//  - `no` is a short enquiry number, shown when the player cannot fix the cause alone. Numbers are stable: never reuse one.
const RELOAD='ページを再読み込みしてから、もう一度ためしてください。';
const TABLE={
 // In a match
 STALE_QUESTION:{text:'問題が次に進んでいたため、いまの答えは送られませんでした。表示中の問題に答えてください。'},
 SEQUENCE_GAP:{text:'通信が遅れて、答えの順番がずれました。表示中の問題から続けてください。'},
 INVALID_SEQUENCE:{text:'通信が遅れて、答えの順番がずれました。表示中の問題から続けてください。'},
 FROZEN:{text:'FREEZE中は答えられません。とけるまで少し待ってください。'},
 KO:{text:'HPが0になったので、もう答えられません。試合が終わるまでお待ちください。'},
 INVALID_TILES:{text:'タイルの組み合わせを受けつけられませんでした。もう一度、2枚を選んでください。'},
 CHEER_LIMIT:{text:'応援できるのは1試合に3回までです。'},
 PLAYER_CANNOT_CHEER:{text:'試合に出ている人は応援できません。'},
 FREEZE_IS_AUTOMATIC:{text:'FREEZEは、ゲージが100%になると自動で発動します。'},
 INVALID_SPECIAL:{text:'いまは必殺技を使えません。'},
 // Finding, resuming and finishing a match
 MAINTENANCE:{text:'オンライン対戦は、ただいまメンテナンス中です。しばらくしてからためしてください。'},
 MATCH_EXPIRED:{text:'時間がたちすぎたため、この対戦は続けられません。メニューに戻って、新しい対戦を始めてください。'},
 MATCH_NOT_FOUND:{text:'対戦が見つかりませんでした。メニューに戻って、もう一度始めてください。'},
 MATCH_NOT_READY:{text:'対戦の準備がまだできていません。少し待ってから、もう一度ためしてください。'},
 CHECKPOINT_CLOSED:{text:'この対戦の画面は閉じられています。メニューから開き直してください。'},
 GHOST_CONFLICT_RESYNC:{text:'別の画面で進んだ内容に合わせています。少し待ってから、もう一度ためしてください。'},
 CANCEL_BEFORE_RESEARCH:{text:'先にいまの検索をキャンセルしてから、もう一度さがしてください。'},
 SEARCH_SLOT_TRANSITION:{text:'検索を切り替えています。少し待ってから、もう一度さがしてください。'},
 SAVE_NOT_COMMITTED:{text:'保存を確認できませんでした。通信を確認して、もう一度ためしてください。'},
 TRANSACTION_FAILED:{text:'保存を確認できませんでした。通信を確認して、もう一度ためしてください。'},
 READ_TIMEOUT:{text:'通信に時間がかかっています。接続を確認して、もう一度ためしてください。'},
 TITLE_NOT_EARNED:{text:'この称号は、まだ取得していません。'},
 UPDATE_REQUIRED:{text:'新しいバージョンが公開されています。ページを再読み込みしてください。'},
 // Account
 AUTH_REQUIRED:{text:'ログインを確認できませんでした。'+RELOAD},
 LINKED_ACCOUNT_REQUIRED:{text:'この端末・ブラウザでは、ログインし直しが必要です。いちどログアウトして、名前と合言葉でログインし直してください。'},
 PROFILE_REQUIRED:{text:'対戦用のプロフィールを確認できませんでした。'+RELOAD,no:'E11'},
 NOT_PARTICIPANT:{text:'この対戦の参加者として確認できませんでした。メニューに戻って、開き直してください。',no:'E12'},
 // Connection / permission (Firebase)
 PERMISSION_DENIED:{text:'サーバーに受けつけてもらえませんでした。'+RELOAD,no:'E21'},
 NETWORK:{text:'通信がとぎれています。接続を確認して、もう一度ためしてください。'},
 // Things a player cannot cause or fix
 INVALID_REQUEST_GROUP:{text:'操作を受けつけられませんでした。'+RELOAD,no:'E31'},
 RECORD_GROUP:{text:'試合の記録を確認できませんでした。'+RELOAD,no:'E32'},
 CLOCK_REVERSED:{text:'時刻の同期がずれました。'+RELOAD,no:'E33'},
 UNKNOWN:{text:'うまく処理できませんでした。'+RELOAD,no:'E99'},
};
const GROUP={
 INVALID_REQUEST_GROUP:['INVALID_MODE','INVALID_DIFFICULTY','INVALID_COMMAND','INVALID_REQUEST','INVALID_GHOST_REQUEST','INVALID_DURATION','NOT_B2'],
 RECORD_GROUP:['INVALID_RECEIPT','UNKNOWN_RECEIPT','UNVERIFIED_RESULT','ARCHIVE_CONFLICT','INVALID_MIGRATION_ID','INVALID_ACCOUNT_KEY','INVALID_ACCOUNT_NAME','INVALID_LEGACY_RATING','MIGRATION_NOT_READY','ACCOUNT_NOT_IN_VERIFIED_MIGRATION'],
 CLOCK_REVERSED:['INVALID_TIME'],
};
const ALIAS=Object.fromEntries(Object.entries(GROUP).flatMap(([key,codes])=>codes.map(c=>[c,key])));
const has=k=>Object.prototype.hasOwnProperty.call(TABLE,k);
const isJapanese=s=>/[\u3040-\u30ff\u4e00-\u9fff]/.test(s);
const parts=e=>e&&typeof e==='object'?{code:String(e.code||''),message:String(e.message||'')}:{code:'',message:String(e==null?'':e)};
// Which row of the table an error belongs to; '' when the message is already guidance in Japanese.
function classify(e){
 const {code,message}=parts(e);
 if(isJapanese(message))return'';
 for(const raw of [message,code]){const c=raw.trim().split(':')[0];if(has(c))return c;if(Object.prototype.hasOwnProperty.call(ALIAS,c))return ALIAS[c];}
 const all=code+' '+message;
 if(/permission[_ ]denied/i.test(all))return'PERMISSION_DENIED';
 if(/disconnect|unavailable|network|offline|timed? ?out|failed to fetch/i.test(all))return'NETWORK';
 return'UNKNOWN';
}
let last={key:'',at:0};
function log(where,e){   // the same error can repeat on every sync tick: one line per 5 seconds is enough
 try{const {code,message}=parts(e),key=where+'|'+code+'|'+message,now=Date.now();if(last.key===key&&now-last.at<5000)return;last={key,at:now};console.warn('[fxf-error] '+(where||'-')+': '+[code,message].filter(Boolean).join(' '),e);}catch(x){}
}
// where: a label for the console. permission: the row to use for a refused write (e.g. 'LINKED_ACCOUNT_REQUIRED' where login is the cause).
function text(e,{where='',permission='PERMISSION_DENIED'}={}){
 log(where,e);
 const key=classify(e);
 if(!key)return parts(e).message;
 const row=TABLE[key==='PERMISSION_DENIED'&&has(permission)?permission:key];
 return row.text+(row.no?`（問い合わせ番号 ${row.no}）`:'');
}
module.exports={text,classify,TABLE,ALIAS};
