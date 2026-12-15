/** Shared browser-owned learning space for text and digital classrooms. */
export type LearningLibraryAccess={username?:string;library_id:string;token:string};
const key='aiteacher.learning.library.v1';
let initializing:Promise<LearningLibraryAccess>|null=null;

export function ensureLearningLibrary():Promise<LearningLibraryAccess>{
 if(!initializing)initializing=(async()=>{
  let saved:unknown=null;try{saved=JSON.parse(localStorage.getItem(key)||'null');}catch{/* A malformed preference is not a usable credential. */}
  if(saved&&typeof saved==='object'&&'library_id' in saved&&'token' in saved&&typeof saved.library_id==='string'&&typeof saved.token==='string')return saved as LearningLibraryAccess;
  const response=await fetch('/api/learning-library',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
  if(!response.ok)throw new Error('学习空间暂未创建成功，请重试。');
  const access=await response.json() as LearningLibraryAccess;
  try{localStorage.setItem(key,JSON.stringify(access));}catch{throw new Error('浏览器无法保存学习空间，请允许本地存储后重试。');}
  return access;
 })().catch(error=>{initializing=null;throw error;});
 return initializing;
}

export async function connectLearningSession(credential:{session_id:string;token:string;title:string}){
 const access=await ensureLearningLibrary();
 const response=await fetch('/api/learning-library/import',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${access.token}`},body:JSON.stringify({sessions:[credential]})});
 const result=await response.json();
 if(!response.ok||result.rejected?.includes(credential.session_id))throw new Error('当前会话未连接到这个学习空间，课程管理工具暂不可用。');
 return access;
}

// Close stale views when another tab switches learners.
if(typeof window!=='undefined')window.addEventListener('storage',e=>{
 if(e.key===key&&e.oldValue!==null)window.location.replace('/?home');
});
