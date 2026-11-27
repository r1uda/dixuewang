import React, { useState, useEffect, useRef } from 'react';
import { 
  PenTool, Sparkles, Download, BarChart3, ArrowRight, Camera, FileImage, 
  Loader2, Trophy, Target, Lightbulb, GraduationCap, Languages, BookOpenCheck, 
  Feather, ChevronLeft, Send, Check, AlertTriangle, XCircle, CheckCircle2,
  RefreshCw, ScanLine, Edit3, MessageSquare, Settings, Save, Zap, Copy, Leaf, Star, TrendingUp, Heart, Type, LayoutTemplate, BookOpen, ScrollText, Info, Plus, Trash2, ImagePlus, Keyboard, AlignLeft, ThumbsUp, Megaphone, MessageCircle, User, Terminal, AlertOctagon, Wifi, WifiOff
} from 'lucide-react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, signInWithCustomToken, onAuthStateChanged } from 'firebase/auth';
import { getFirestore, collection, addDoc, onSnapshot, serverTimestamp } from 'firebase/firestore';

// ==========================================
// 0. 全局配置 & Firebase 初始化
// ==========================================
// Firebase 实例容器
let app, auth, db;
let isFirebaseAvailable = false;
let appId = 'default_app_id';

try {
  if (typeof __firebase_config !== 'undefined' && __firebase_config) {
    const firebaseConfig = JSON.parse(__firebase_config);
    app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getFirestore(app);
    isFirebaseAvailable = true;
    
    // 清洗 appId
    const rawAppId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';
    appId = rawAppId.replace(/[^a-zA-Z0-9_-]/g, '_');
  }
} catch (e) {
  console.warn("Firebase init skipped (Offline Mode):", e);
}

// 考试类型定义
const EXAM_TYPES = {
  practical: { 
    id: 'practical', 
    name: '英语-应用文', 
    maxScore: 15, 
    icon: LayoutTemplate,
    desc: '信件/通知/演讲稿',
    lang: 'English'
  },
  continuation: { 
    id: 'continuation', 
    name: '英语-读后续写', 
    maxScore: 25, 
    icon: BookOpen,
    desc: '情节续写/概要写作',
    lang: 'English'
  },
  chinese: { 
    id: 'chinese', 
    name: '语文作文', 
    maxScore: 60, 
    icon: ScrollText, 
    desc: '高考议论文/记叙文', 
    lang: 'Chinese' 
  }
};

// ==========================================
// 1. 基础设施：Toast & JSON Helper
// ==========================================
const ToastContext = React.createContext(null);

const ToastProvider = ({ children }) => {
  const [toasts, setToasts] = useState([]);
  const addToast = (message, type = 'info') => {
    const id = Date.now();
    const msgStr = typeof message === 'string' ? message : JSON.stringify(message);
    setToasts(prev => [...prev, { id, message: msgStr, type }]);
    setTimeout(() => setToasts(p => p.filter(t => t.id !== id)), 4000);
  };
  return (
    <ToastContext.Provider value={{ addToast }}>
      {children}
      <div className="fixed top-6 left-1/2 -translate-x-1/2 z-[9999] flex flex-col gap-3 w-full max-w-sm px-4 pointer-events-none">
        {toasts.map(t => (
          <div key={t.id} className={`pointer-events-auto flex items-center p-4 rounded-2xl shadow-xl shadow-indigo-500/20 animate-in slide-in-from-top-4 border backdrop-blur-xl ${
            t.type==='error'?'bg-red-50/90 border-red-100 text-red-700':
            t.type==='success'?'bg-emerald-50/90 border-emerald-100 text-emerald-700':
            'bg-white/90 border-slate-200 text-slate-700'
          }`}>
            {t.type==='error' ? <XCircle className="w-5 h-5 mr-3 shrink-0"/> : 
             t.type==='success' ? <CheckCircle2 className="w-5 h-5 mr-3 shrink-0"/> : 
             <Zap className="w-5 h-5 mr-3 text-amber-500 shrink-0"/>}
            <span className="text-sm font-medium">{t.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
};
const useToast = () => React.useContext(ToastContext);

// 图片压缩工具
const compressImage = (file) => {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target.result;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxWidth = 1920; 
        let width = img.width;
        let height = img.height;
        
        if (width > maxWidth) {
          height *= maxWidth / width;
          width = maxWidth;
        }
        
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        
        const compressedBase64 = canvas.toDataURL('image/jpeg', 0.7);
        resolve(compressedBase64);
      };
    };
  });
};

const cleanAndParseJSON = (rawText) => {
  if (!rawText) return null;
  try {
    let text = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
    if (text.startsWith('json')) text = text.slice(4).trim();
    const firstBrace = text.indexOf('{');
    const lastBrace = text.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace !== -1) {
      text = text.substring(firstBrace, lastBrace + 1);
    }
    return JSON.parse(text);
  } catch (err) {
    console.warn("JSON修复尝试:", err);
    try {
        let fixed = text.replace(/,(\s*[}\]])/g, '$1'); 
        fixed = fixed.replace(/:\s*`([^`]*)`/g, ': "$1"'); 
        return JSON.parse(fixed);
    } catch(e) { throw new Error("AI 返回数据格式异常，无法解析"); }
  }
};

const sanitizeUrl = (url) => {
  if (!url) return "https://api.deepseek.com/chat/completions";
  if (url.includes('](')) {
    const match = url.match(/\((https?:\/\/[^)]+)\)/);
    if (match) return match[1];
  }
  if (url.includes('deepseek')) return "https://api.deepseek.com/chat/completions";
  return url.replace(/[\[\]]/g, '').trim();
};

const safeRender = (content) => {
    if (content === null || content === undefined) return "";
    if (typeof content === 'string' || typeof content === 'number') return content;
    if (Array.isArray(content)) return content.join(' ');
    if (typeof content === 'object') {
        try { return JSON.stringify(content); } catch { return ""; }
    }
    return "";
};

// ==========================================
// 2. 双引擎 API 架构
// ==========================================

const callZhipuOCR = async (base64Image, language = 'English') => {
  try {
    const langPrompt = language === 'Chinese' 
      ? "OCR Task: 提取图片中的【中文文本】。保持原有标点符号。直接输出纯文本，不要包含任何多余解释。"
      : "OCR Task: Extract 【English text ONLY】 from this image. Maintain original punctuation. Return ONLY the text, no extra words.";

    const res = await fetch("/api/zhipu", {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/json' 
      },
      body: JSON.stringify({
        model: "glm-4v-flash",
        messages: [
          { 
            role: "user", 
            content: [
                { type: "text", text: langPrompt }, 
                { type: "image_url", image_url: { url: base64Image } }
            ] 
          }
        ],
        stream: false
      })
    });
    if (!res.ok) throw new Error(`OCR Error: ${res.status}`);
    const data = await res.json();
    return data.choices?.[0]?.message?.content?.replace(/```/g, '').trim() || "";
  } catch (e) { throw e; }
};

const callTextLLM = async (prompt, config) => {
  const apiKey = config?.apiKey?.trim();
  let rawBaseURL = config?.baseURL || "https://api.deepseek.com/chat/completions";
  const endpoint = new URL(sanitizeUrl(rawBaseURL));
  const providerRoutes = {
    'api.deepseek.com': '/api/deepseek',
    'open.bigmodel.cn': '/api/zhipu',
  };
  const baseURL = apiKey ? endpoint.href : providerRoutes[endpoint.hostname];
  if (!baseURL) throw new Error("使用自定义模型地址需要在引擎设置中填写自己的 API Key");
  const model = config?.model || "deepseek-chat";

  try {
    const res = await fetch(baseURL, {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {})
      },
      body: JSON.stringify({
        model: model,
        messages: [{ role: "user", content: prompt }],
        temperature: 0.3,
        max_tokens: 8192,
        stream: false,
        response_format: { type: "json_object" } 
      })
    });
    if (!res.ok) {
        const errText = await res.text();
        if (res.status === 402) throw new Error("INSUFFICIENT_BALANCE");
        throw new Error(`API Error: ${res.status} ${errText}`);
    }
    const data = await res.json();
    return data.choices?.[0]?.message?.content || "";
  } catch (e) { throw e; }
};

const apiStep2_Analyze = async (ocrText, topicText, config, examTypeKey = 'practical') => {
  const examType = EXAM_TYPES[examTypeKey];
  
  let rubricPrompt = "";
  if (examTypeKey === 'practical') {
    rubricPrompt = `类型：高考英语-应用文 (15分)。重点：格式、语域、要点完整性、语言准确性。`;
  } else if (examTypeKey === 'continuation') {
    rubricPrompt = `类型：高考英语-读后续写 (25分)。重点：协同效应(Synergy)、情节逻辑、动作链、情感描写、心理活动是否符合前文。`;
  } else if (examTypeKey === 'chinese') {
    rubricPrompt = `类型：高考语文作文 (60分)。重点：立意深刻、结构严谨、文采斐然。`;
  }

  let topicContext = "";
  if (topicText && topicText.length > 5) {
      topicContext = `
      【作文题目/前文内容 (Topic/Context)】:
      ${topicText}
      
      【特别指令 - 跑题检测 (Off-topic Check)】:
      1. **审题**: 考生的作文是否完全覆盖了题目要求？是否有跑题(off-topic)？
      2. **逻辑**: (若是续写) 考生的情节发展是否符合前文逻辑？人物心理变化是否突兀？
      3. **警告**: 如果发现内容与题目无关，或者逻辑崩坏，必须在 annotations 或 sentenceAnalysis 中标红并严厉指出！
      `;
  } else {
      topicContext = "【注意】: 用户未提供题目，请主要针对语言质量进行评估，但仍需检查内部逻辑是否自洽。";
  }

  const prompt = `
  Role: Extremely strict Gaokao Exam Grader & Coach.
  Task: Analyze the student's essay below.
   
  ${rubricPrompt}
  ${topicContext}

  【CRITICAL INSTRUCTIONS】
  1. **Strict Grading**: Give a realistic score out of ${examType.maxScore}.
  2. **FULL Coverage**: Analyze EVERY SINGLE SENTENCE.
  3. **Output Language**: CHINESE (中文).
  4. **Detailed Explanations**: 
     - "comment" MUST be detailed (20-40 words).
  5. **Sentence Polish**:
     - Provide 3 distinct options: Native (地道), Academic (学术), Elegant (高分/文学).
     - **Vocabulary Extraction**: For each option, identify 1-2 advanced words/phrases used and provide their Chinese meaning.
  
  【ANNOTATION RULES (IMPORTANT)】
  - **Minimal Scope**: Only include the *specific incorrect word(s)* in the "text" field. DO NOT include surrounding correct words.
  - Example: If "because, apparently" is written but only "apparently" is wrong, "text" should be "apparently", NOT "because, apparently".
  - **No Duplicates**: Do not create overlapping annotations for the same error.

  【JSON Response Format】
  {
    "score": Number (0-${examType.maxScore}),
    "dimensions": { 
        "grammar_or_structure": 0-${examType.maxScore}, 
        "vocab_or_language": 0-${examType.maxScore}, 
        "logic_or_theme": 0-${examType.maxScore}, 
        "task_response": 0-${examType.maxScore} 
    },
    "sentenceAnalysis": [ 
      // 仅包含有待改进的句子
      {
        "original": "Original sentence text",
        "hasError": boolean,
        "errorDetail": "Brief error name or null",
        "options": [
           { 
             "type": "Native", "text": "...", "desc": "地道口语", 
             "vocab": [{"word": "word1", "mean": "中文义"}]
           },
           { 
             "type": "Academic", "text": "...", "desc": "学术书面",
             "vocab": [{"word": "word1", "mean": "中文义"}]
           },
           { 
             "type": "Elegant", "text": "...", "desc": "高分文采",
             "vocab": [{"word": "word1", "mean": "中文义"}]
           }
        ],
        "reason": "Why change? (中文)"
      }
    ],
    "highlights": [
      // 仅包含写得好的句子
      {
         "text": "原句",
         "reason": "为什么好？(例如：使用了倒装句/精准动词/修辞)",
         "levelUp": "锦上添花版 (可选)",
         "advancedWords": ["word (释义)"]
      }
    ],
    "annotations": [ 
      { "text": "wrong_part", "suggestion": "correction", "type": "error", "comment": "Detailed explanation" }
    ],
    "report": { 
        "summary": "Detailed Chinese review (>200 words). Point out shortcomings.", 
        "mental_analysis": "分析学生的写作心路历程、逻辑漏洞及不及之处",
        "actionPlan": ["Advice 1", "Advice 2"] 
    }
  }
  【Essay Text (${examType.lang})】:
  ${ocrText}
  `;
  
  const jsonStr = await callTextLLM(prompt, config);
  return cleanAndParseJSON(jsonStr);
};

const apiSentencePolish = async (input, config) => {
  const prompt = `
  Input: "${input}"
  Task: Bilingual Expert Editor.
  1. Provide 3 versions: Academic, Native, Elegant.
  2. **CRITICAL**: For each version, provide the **English sentence** AND its **Chinese translation**.
  Format: JSON only.
  {
    "versions": [
      { 
        "style": "Academic", 
        "english": "English sentence...", 
        "chinese": "中文翻译...", 
        "desc": "Usage context" 
      },
      ...
    ],
    "analysis": "Chinese analysis..."
  }`;
  const jsonStr = await callTextLLM(prompt, config);
  return cleanAndParseJSON(jsonStr);
};

// ==========================================
// 3. UI 组件
// ==========================================

const AuroraBackground = () => (
  <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden bg-slate-50">
    <div className="absolute top-[-10%] left-[-10%] w-[50%] h-[50%] bg-purple-200/40 rounded-full blur-[120px] animate-pulse"></div>
    <div className="absolute bottom-[-10%] right-[-10%] w-[50%] h-[50%] bg-teal-200/40 rounded-full blur-[120px] animate-pulse" style={{animationDelay: '1s'}}></div>
    <div className="absolute top-[40%] left-[40%] w-[30%] h-[30%] bg-blue-200/30 rounded-full blur-[100px] animate-pulse" style={{animationDelay: '2s'}}></div>
  </div>
);

// 留言板组件
const MessageBoard = ({ onClose, userProfile, setUserProfile }) => {
  const [step, setStep] = useState(userProfile.nick ? 'chat' : 'nick'); 
  const [inputNick, setInputNick] = useState("");
  const [inputMsg, setInputMsg] = useState("");
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState(null); 
  const scrollRef = useRef(null);
  const { addToast } = useToast();
  const [currentUser, setCurrentUser] = useState(null);

  // 1. 初始化认证 (只做一次)
  useEffect(() => {
    if (!isFirebaseAvailable) {
      setLoading(false);
      setErrorMsg("服务暂不可用 (本地离线模式)");
      // 本地模式加载
      const localMsgs = JSON.parse(localStorage.getItem('local_messages') || '[]');
      setMessages(localMsgs);
      return;
    }

    const initAuth = async () => {
        try {
            if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
                await signInWithCustomToken(auth, __initial_auth_token);
            } else {
                if (!auth.currentUser) {
                    await signInAnonymously(auth);
                }
            }
        } catch (e) { 
            console.error("Auth failed:", e);
            try { await signInAnonymously(auth); } 
            catch(e2) { setErrorMsg("无法连接服务器"); }
        }
    };
    initAuth();
    
    const unsubscribeAuth = onAuthStateChanged(auth, (u) => {
        setCurrentUser(u);
    });
    return () => unsubscribeAuth();
  }, []);

  // 2. 监听数据 (依赖 currentUser)
  useEffect(() => {
    if (!isFirebaseAvailable) return;
    if (!currentUser) return;
    
    const q = collection(db, 'artifacts', appId, 'public', 'data', 'messages');
    const unsubscribe = onSnapshot(q, (snapshot) => {
        const msgs = snapshot.docs.map(doc => doc.data());
        msgs.sort((a, b) => (a.timestamp?.seconds || 0) - (b.timestamp?.seconds || 0));
        setMessages(msgs);
        setLoading(false);
        setErrorMsg(null);
        if(scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }, (error) => {
      console.error("Firestore error:", error);
      setLoading(false);
      setErrorMsg("无法加载留言 (可能权限不足)");
    });
    return () => unsubscribe();
  }, [currentUser]);

  const handleNickSubmit = () => {
    if(!inputNick.trim()) return;
    const profile = { nick: inputNick.trim(), isDev: false };
    setUserProfile(profile);
    localStorage.setItem('user_profile', JSON.stringify(profile));
    setStep('chat');
  };

  const handleSend = async () => {
    if(!inputMsg.trim()) return;
    
    const newMsg = {
        text: inputMsg,
        nick: userProfile.nick,
        isDev: false,
        timestamp: { seconds: Date.now() / 1000 }
    };

    if (!isFirebaseAvailable) {
        // 本地模式
        const updated = [...messages, newMsg];
        setMessages(updated);
        localStorage.setItem('local_messages', JSON.stringify(updated));
        setInputMsg("");
        if(scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    } else {
        // 云端模式
        if(!currentUser) { addToast("连接中...", "error"); return; }
        try {
            await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'messages'), {
                ...newMsg,
                timestamp: serverTimestamp()
            });
            setInputMsg("");
        } catch(e) { addToast("发送失败", "error"); }
    }
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/40 backdrop-blur-md p-4 animate-in fade-in" onClick={onClose}>
      <div className="bg-white rounded-[2rem] shadow-2xl w-full max-w-md h-[600px] flex flex-col relative overflow-hidden" onClick={e=>e.stopPropagation()}>
        <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-white/80 backdrop-blur">
          <h3 className="font-bold text-lg flex items-center text-slate-800"><MessageCircle className="w-5 h-5 mr-2 text-indigo-500"/> 留言板 <span className={`ml-2 w-2 h-2 rounded-full ${currentUser?'bg-emerald-500':'bg-red-500 animate-pulse'}`}></span></h3>
          <button onClick={onClose}><XCircle className="w-6 h-6 text-slate-300 hover:text-slate-500"/></button>
        </div>

        <div className="flex-1 overflow-hidden relative bg-slate-50">
          {step === 'nick' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-8 text-center animate-in slide-in-from-right">
               <div className="w-16 h-16 bg-indigo-100 rounded-full flex items-center justify-center mb-6 text-indigo-500"><User className="w-8 h-8"/></div>
               <h4 className="text-xl font-bold text-slate-800 mb-2">欢迎来到留言板</h4>
               <p className="text-slate-500 mb-6 text-sm">现在还在开发中（）好像用不了</p>
               <input className="w-full p-3 border border-slate-200 rounded-xl mb-4 text-center outline-none focus:border-indigo-500" placeholder="请输入昵称..." value={inputNick} onChange={e=>setInputNick(e.target.value)} />
               <button onClick={handleNickSubmit} className="w-full py-3 bg-indigo-600 text-white rounded-xl font-bold hover:bg-indigo-700 transition">进入留言板</button>
            </div>
          )}

          {step === 'chat' && (
             <div className="absolute inset-0 flex flex-col">
                <div className="flex-1 overflow-y-auto p-4 space-y-4" ref={scrollRef}>
                   {loading && !errorMsg ? <div className="text-center py-10"><Loader2 className="w-8 h-8 animate-spin text-slate-300 mx-auto"/></div> : 
                    errorMsg ? <div className="text-center py-10 text-slate-400 flex flex-col items-center"><AlertOctagon className="w-8 h-8 mb-2"/><p>{errorMsg}</p></div> :
                    messages.map((msg, i) => (
                      <div key={i} className={`flex flex-col ${msg.nick === userProfile.nick ? 'items-end' : 'items-start'}`}>
                         <div className="flex items-center gap-2 mb-1 px-1">
                            <span className={`text-[10px] ${msg.isDev ? 'text-amber-600 font-bold' : 'text-slate-400'}`}>
                               {msg.isDev && "👑 "} {msg.nick}
                            </span>
                         </div>
                         <div className={`max-w-[80%] p-3 rounded-2xl text-sm leading-relaxed shadow-sm ${
                           msg.nick === userProfile.nick 
                             ? 'bg-indigo-500 text-white rounded-tr-none' 
                             : (msg.isDev ? 'bg-amber-50 text-amber-900 border border-amber-100 rounded-tl-none' : 'bg-white text-slate-700 rounded-tl-none')
                         }`}>
                           {safeRender(msg.text)}
                         </div>
                      </div>
                    ))
                   }
                   {messages.length === 0 && !loading && !errorMsg && (
                      <div className="text-center py-10 text-slate-400 text-sm">暂无留言，抢个沙发吧~</div>
                   )}
                </div>
                <div className="p-3 bg-white border-t border-slate-100 flex gap-2">
                   <input className="flex-1 p-3 bg-slate-50 rounded-xl outline-none focus:ring-2 focus:ring-indigo-100 text-sm" 
                     placeholder="说点什么..." value={inputMsg} onChange={e=>setInputMsg(e.target.value)} onKeyDown={e=>e.key==='Enter'&&handleSend()}/>
                   <button onClick={handleSend} className="p-3 bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 transition"><Send className="w-4 h-4"/></button>
                </div>
             </div>
          )}
        </div>
      </div>
    </div>
  );
};

const AnnouncementModal = ({ onClose }) => (
  <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/20 backdrop-blur-sm p-4 animate-in fade-in" onClick={onClose}>
    <div className="bg-white rounded-2xl shadow-2xl p-6 max-w-sm w-full relative overflow-hidden border border-white/60" onClick={e => e.stopPropagation()}>
      <div className="absolute top-0 left-0 w-full h-1.5 bg-gradient-to-r from-amber-400 to-orange-400"></div>
      <button onClick={onClose} className="absolute top-4 right-4 text-slate-300 hover:text-slate-500 transition"><XCircle className="w-6 h-6"/></button>
      
      <div className="flex flex-col items-center text-center">
        <div className="w-14 h-14 bg-amber-50 rounded-full flex items-center justify-center mb-4 text-amber-500 shadow-sm border border-amber-100">
          <Megaphone className="w-7 h-7"/>
        </div>
        <h3 className="text-xl font-bold text-slate-800 mb-2">站点公告</h3>
        
        <div className="bg-slate-50 rounded-xl p-4 w-full text-left border border-slate-100 mb-6">
           <p className="text-slate-600 text-sm leading-relaxed mb-2 font-medium">✨ 更新日志 v7.1：</p>
           <ul className="text-slate-500 text-xs space-y-2 list-disc list-inside">
             <li>目前主攻英语作文，语文作文是附带的，不专业，别用了</li>
             <li><strong>英语作文新加了上课说没有的根据人物状态判断话该不该说以及思路是否跑偏等功能</strong></li>
             <li>只能说这方面ai确实难搞，但是肯定能比txw的强</li>
             <li>留言板好像用不了，难搞</li>
             <li><strong>接下来准备加判断数学题过程功能（但是啥时候能加上就不知道了）</strong></li>
           </ul>
        </div>
        
        <button 
          onClick={onClose}
          className="w-full py-3 bg-gradient-to-r from-amber-400 to-orange-400 text-white rounded-xl font-bold hover:shadow-lg transition active:scale-[0.98]"
        >
          我知道了
        </button>
      </div>
    </div>
  </div>
);

const donationImage = import.meta.env.VITE_DONATION_IMAGE_URL;
const DonateModal = ({ onClose }) => (
  <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/20 backdrop-blur-sm p-4 animate-in fade-in" onClick={onClose}>
    <div className="bg-white rounded-2xl shadow-2xl p-6 max-w-sm w-full relative overflow-hidden" onClick={e => e.stopPropagation()}>
      <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-pink-500 to-rose-500"></div>
      <button onClick={onClose} className="absolute top-4 right-4 text-slate-300 hover:text-slate-500 transition">
        <XCircle className="w-6 h-6"/>
      </button>
      <div className="flex flex-col items-center text-center">
        <div className="w-12 h-12 bg-rose-50 rounded-full flex items-center justify-center mb-4 text-rose-500">
          <Heart className="w-6 h-6 fill-current"/>
        </div>
        <h3 className="text-lg font-bold text-slate-800 mb-2">捐赠开发者</h3>
        <p className="text-slate-500 text-sm mb-6 leading-relaxed px-4">
          这的话之前写的还是费用不紧急，但是现在由于模型升级批作文好像变贵了
          现在批一次作文大约要5分钱左右，够用肯定够用，但是如果人多大概就会出现费用不足的问题了
          所以想帮忙的可以捐赠个两三块钱或者一两块钱
          当然不捐赠也是完全没问题的^-^<br/>
          阿里嘎多
        </p>
        <div className="w-48 h-48 bg-slate-100 rounded-xl flex items-center justify-center mb-4 border border-slate-200 p-2 overflow-hidden relative">
           <img src={donationImage} alt="收款码" className="w-full h-full object-contain rounded-lg"/>
        </div>
        <p className="text-xs text-slate-300">长按识别 / 截图扫码</p>
      </div>
    </div>
  </div>
);

const SettingsModal = ({ config, onSave, onClose }) => {
  const [localConfig, setLocalConfig] = useState(config);
  const presets = {
    deepseek: { name: "DeepSeek-V3", url: "https://api.deepseek.com/chat/completions", model: "deepseek-chat", key: "" },
    zhipu: { name: "智谱 GLM-4", url: "https://open.bigmodel.cn/api/paas/v4/chat/completions", model: "glm-4-flash", key: "" },
  };
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-teal-900/20 backdrop-blur-md p-4 animate-in fade-in">
      <div className="bg-white/90 backdrop-blur-xl rounded-3xl shadow-2xl w-full max-w-md overflow-hidden border border-white/50">
        <div className="p-6 border-b border-slate-100/50">
          <h3 className="text-xl font-bold flex items-center text-teal-800"><Settings className="mr-2 w-5 h-5 text-indigo-500"/> 引擎设置</h3>
        </div>
        <div className="p-6 space-y-4">
          <div className="flex gap-3 mb-2">
            <button onClick={()=>setLocalConfig({apiKey: presets.zhipu.key, baseURL: presets.zhipu.url, model: presets.zhipu.model})} 
              className="flex-1 py-3 bg-slate-100 hover:bg-slate-200 rounded-2xl text-xs font-bold text-slate-600 transition border border-slate-200">
              智谱 GLM-4 (免费)
            </button>
            <button onClick={()=>setLocalConfig({apiKey: presets.deepseek.key, baseURL: presets.deepseek.url, model: presets.deepseek.model})} 
              className="flex-1 py-3 bg-gradient-to-br from-indigo-50 to-indigo-100 hover:from-indigo-100 hover:to-indigo-200 text-indigo-700 rounded-2xl text-xs font-bold transition border border-indigo-200">
              DeepSeek-V3 (推荐)
            </button>
          </div>
          <div className="space-y-3">
            <input type="password" value={localConfig.apiKey} onChange={e=>setLocalConfig({...localConfig, apiKey: e.target.value})} className="w-full p-3 bg-white/50 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-teal-500 outline-none" placeholder="API Key" />
            <input type="text" value={localConfig.baseURL} onChange={e=>setLocalConfig({...localConfig, baseURL: e.target.value})} className="w-full p-3 bg-white/50 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-teal-500 outline-none text-slate-500" placeholder="Base URL" />
          </div>
        </div>
        <div className="p-4 bg-slate-50/50 flex justify-end gap-3">
          <button onClick={onClose} className="px-5 py-2 text-sm text-slate-500 hover:text-slate-700">取消</button>
          <button onClick={()=>{onSave(localConfig); onClose();}} className="px-6 py-2 bg-gradient-to-r from-teal-500 to-emerald-500 text-white text-sm font-bold rounded-xl hover:shadow-lg hover:shadow-teal-200 transition transform hover:-translate-y-0.5">保存</button>
        </div>
      </div>
    </div>
  );
};

const VisualCorrectionView = ({ text, annotations, correctedText }) => {
  const [activeId, setActiveId] = useState(null);
  const { addToast } = useToast();
  
  if (!text) return <div className="p-12 text-center text-slate-400 font-light">暂无批改内容</div>;
  const safeAnnotations = annotations || [];
  
  const isChinese = /[\u4e00-\u9fa5]/.test(text);
  const wordCount = isChinese ? text.replace(/\s/g, '').length : text.split(/[\s,.]+/).filter(w => w.length > 0).length;
  
  const renderContent = () => {
    const matches = [];
    const occupiedRanges = [];
    const sortedAnnotations = [...safeAnnotations].sort((a, b) => b.text.length - a.text.length);

    sortedAnnotations.forEach(ann => {
      if (!ann.text) return;
      let searchStartIndex = 0;
      let found = false;
      while (!found) {
        const index = text.indexOf(ann.text, searchStartIndex);
        if (index === -1) break; 
        const end = index + ann.text.length;
        const isOverlap = occupiedRanges.some(range => (index < range.end && end > range.start));
        if (!isOverlap) {
          matches.push({ ...ann, index, length: ann.text.length });
          occupiedRanges.push({ start: index, end: end });
          found = true;
        } else { searchStartIndex = index + 1; }
      }
    });
    matches.sort((a, b) => a.index - b.index);
    const elements = [];
    let lastIndex = 0;
    matches.forEach((match, i) => {
      if (match.index > lastIndex) elements.push(<span key={`t-${i}`}>{text.substring(lastIndex, match.index)}</span>);
      const isError = match.type === 'error';
      const color = isError ? "red" : "amber";
      const isActive = activeId === i;

      elements.push(
        <span key={`a-${i}`} className="group inline-block mx-0.5 relative">
          <span 
            className="relative cursor-pointer"
            onClick={(e) => {
               e.stopPropagation();
               setActiveId(isActive ? null : i);
            }}
          >
            <span className={`decoration-${color}-500/60 line-through decoration-2 text-slate-400/80`}>
              {text.substring(match.index, match.index + match.length)}
            </span>
            {isActive && (
              <div className="absolute z-50 bottom-full left-1/2 -translate-x-1/2 mb-2 w-64 p-3 bg-slate-800/95 backdrop-blur text-white text-sm rounded-xl shadow-xl animate-in fade-in zoom-in-95" onClick={(e)=>e.stopPropagation()}>
                 <div className="font-bold mb-1 flex items-center">
                    {isError ? <XCircle className="w-3 h-3 mr-1 text-red-400"/> : <Info className="w-3 h-3 mr-1 text-amber-400"/>}
                    {isError ? '错误原因' : '优化建议'}
                 </div>
                 <p className="leading-relaxed text-slate-200 text-xs">{safeRender(match.comment)}</p>
                 <div className="absolute top-full left-1/2 -translate-x-1/2 -mt-1 border-4 border-transparent border-t-slate-800/95"></div>
              </div>
            )}
          </span>
          <span className={`ml-1 text-${color}-600 font-handwriting font-bold text-xl`}>
             {match.suggestion}
          </span>
        </span>
      );
      lastIndex = match.index + match.length;
    });
    if (lastIndex < text.length) elements.push(<span key="end">{text.substring(lastIndex)}</span>);
    return elements;
  };

  useEffect(() => {
    const closeAll = () => setActiveId(null);
    document.addEventListener('click', closeAll);
    return () => document.removeEventListener('click', closeAll);
  }, []);

  return (
    <div className="relative bg-[#fdfbf7] shadow-xl shadow-stone-200/50 rounded-2xl min-h-[500px] border border-stone-100 font-sans text-base md:text-xl overflow-hidden p-6 md:p-14 leading-[2.5rem] md:leading-[3.5rem] text-slate-800 tracking-wide whitespace-pre-wrap">
      <div className="absolute top-4 right-6 flex items-center gap-3">
        {correctedText && (
          <button 
            onClick={() => {
              navigator.clipboard.writeText(correctedText);
              addToast("修正后全文已复制", "success");
            }}
            className="bg-white/80 backdrop-blur border border-indigo-200 text-indigo-600 px-3 py-1 rounded-full text-xs font-bold flex items-center shadow-sm hover:bg-indigo-50 transition"
          >
            <Copy className="w-3 h-3 mr-1.5"/> 复制全文
          </button>
        )}
        <div className="bg-white/80 backdrop-blur border border-slate-200 px-3 py-1 rounded-full text-xs text-slate-400 font-mono flex items-center shadow-sm">
          <Type className="w-3 h-3 mr-1.5"/>
          {isChinese ? '字数' : 'Words'}: <span className="font-bold text-slate-600 ml-1">{wordCount}</span>
        </div>
      </div>

      <div className="absolute inset-0 pointer-events-none opacity-[0.03]" style={{
          backgroundImage: 'radial-gradient(#444 1px, transparent 1px)',
          backgroundSize: '20px 20px'
      }}></div>
      <div className="absolute inset-0 pointer-events-none opacity-5" style={{
          backgroundImage: 'linear-gradient(#a8a29e 1px, transparent 1px)', 
          backgroundSize: '100% 3.5rem', 
          marginTop: '1.2rem'
      }}></div>
      <div className="relative z-10">{renderContent()}</div>
    </div>
  );
};

const EssayGrader = ({ onBack, config, setConfig }) => {
  const [step, setStep] = useState('upload'); 
  const [examTypeKey, setExamTypeKey] = useState('practical'); 
  
  const [promptInputMode, setPromptInputMode] = useState('image'); 
  const [essayInputMode, setEssayInputMode] = useState('image');   

  const [promptImages, setPromptImages] = useState([]);
  const [essayImages, setEssayImages] = useState([]);
  
  const [promptTextRaw, setPromptTextRaw] = useState(""); 
  const [essayTextRaw, setEssayTextRaw] = useState("");   

  const [ocrText, setOcrText] = useState("");
  const [finalTopicText, setFinalTopicText] = useState("");
  
  const [result, setResult] = useState(null);
  const [activeTab, setActiveTab] = useState('polished');
  
  const promptInputRef = useRef(null);
  const essayInputRef = useRef(null);
  const { addToast } = useToast();

  const handleImageSelect = (e, type) => {
    const files = Array.from(e.target.files);
    if (!files.length) return;
    files.forEach(file => {
        if(file.size > 8*1024*1024) { addToast("单张图片请小于 8MB", "error"); return; }
        const reader = new FileReader();
        reader.onload = () => {
            if (type === 'prompt') setPromptImages(prev => [...prev, reader.result]);
            else setEssayImages(prev => [...prev, reader.result]);
        };
        reader.readAsDataURL(file);
    });
  };

  const removeImage = (index, type) => {
      if (type === 'prompt') setPromptImages(prev => prev.filter((_, i) => i !== index));
      else setEssayImages(prev => prev.filter((_, i) => i !== index));
  };

  const startProcess = async () => {
      if (essayInputMode === 'image' && essayImages.length === 0) return addToast("请至少上传一张作文图片", "error");
      if (essayInputMode === 'text' && !essayTextRaw.trim()) return addToast("请输入作文内容", "error");

      setStep('ocr_processing'); 
      const selectedType = EXAM_TYPES[examTypeKey];
      
      try {
          let topicResult = "";
          if (promptInputMode === 'text') {
              topicResult = promptTextRaw;
          } else if (promptImages.length > 0) {
              const promptPromises = promptImages.map(img => callZhipuOCR(img, selectedType.lang));
              const res = await Promise.all(promptPromises);
              topicResult = res.join("\n\n");
          }

          let essayResult = "";
          if (essayInputMode === 'text') {
              essayResult = essayTextRaw;
          } else {
              const essayPromises = essayImages.map(img => callZhipuOCR(img, selectedType.lang));
              const res = await Promise.all(essayPromises);
              essayResult = res.join("\n\n");
          }

          setFinalTopicText(topicResult);
          setOcrText(essayResult); 
          setStep('confirm_text');

      } catch (e) {
          setStep('upload');
          addToast("识别失败: " + e.message, "error");
      }
  };

  const runAnalysis = async () => {
    if(!ocrText.trim()) return addToast("作文内容不能为空", "error");
    setStep('analyze_processing');
    try {
      const res = await apiStep2_Analyze(ocrText, finalTopicText, config, examTypeKey);
      setResult(res);
      setStep('result');
      setActiveTab('polished');
    } catch (e) {
      setStep('confirm_text');
      if (e.message.includes("INSUFFICIENT_BALANCE")) {
          addToast("DeepSeek 余额不足！已自动切换回免费智谱 AI，请重试。", "error");
          setConfig({ apiKey: "", baseURL: "https://open.bigmodel.cn/api/paas/v4/chat/completions", model: "glm-4-flash" });
      } else {
          addToast("分析失败: " + e.message, "error");
      }
    }
  };

  const selectedExam = EXAM_TYPES[examTypeKey];

  return (
    <div className="animate-in slide-in-from-right duration-500 relative z-10">
      <div className="flex justify-between items-center mb-6">
        <button onClick={onBack} className="flex items-center text-slate-400 hover:text-teal-600 transition"><ChevronLeft className="w-5 h-5 mr-1"/>返回</button>
        {step === 'result' && <button onClick={()=>setStep('upload')} className="text-sm text-teal-600 font-bold bg-teal-50 px-4 py-2 rounded-full hover:bg-teal-100 transition">新测验</button>}
      </div>

      {step === 'upload' && (
        <div className="space-y-8">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
             {Object.values(EXAM_TYPES).map(type => (
               <div 
                 key={type.id} 
                 onClick={() => setExamTypeKey(type.id)}
                 className={`cursor-pointer p-4 rounded-2xl border transition-all ${examTypeKey === type.id ? 'bg-teal-50 border-teal-500 shadow-md ring-1 ring-teal-500' : 'bg-white/60 border-white hover:bg-white hover:border-slate-200'}`}
               >
                 <div className="flex items-center gap-3 mb-2">
                   <div className={`p-2 rounded-lg ${examTypeKey === type.id ? 'bg-teal-100 text-teal-600' : 'bg-slate-100 text-slate-500'}`}>
                      <type.icon className="w-5 h-5" />
                   </div>
                   <div>
                     <h4 className={`font-bold text-sm ${examTypeKey === type.id ? 'text-teal-800' : 'text-slate-700'}`}>{type.name}</h4>
                     <span className="text-xs text-slate-400">满分 {type.maxScore}</span>
                   </div>
                 </div>
                 <p className="text-xs text-slate-500 ml-1">{type.desc}</p>
               </div>
             ))}
          </div>

          <div className="grid md:grid-cols-2 gap-6">
            <div className="space-y-3">
               <div className="flex justify-between items-center">
                 <h4 className="font-bold text-slate-700 flex items-center"><BookOpenCheck className="w-4 h-4 mr-2"/> 题目 (可选)</h4>
                 <div className="flex bg-white/50 rounded-lg p-1 text-xs">
                    <button onClick={()=>setPromptInputMode('image')} className={`px-2 py-1 rounded ${promptInputMode==='image'?'bg-white shadow text-teal-600':'text-slate-400'}`}>图片</button>
                    <button onClick={()=>setPromptInputMode('text')} className={`px-2 py-1 rounded ${promptInputMode==='text'?'bg-white shadow text-teal-600':'text-slate-400'}`}>文本</button>
                 </div>
               </div>
               
               {promptInputMode === 'image' ? (
                 <div className="bg-white/60 border-2 border-dashed border-slate-200 rounded-2xl min-h-[200px] p-4 flex flex-wrap gap-2 relative">
                    {promptImages.map((img, i) => (
                      <div key={i} className="relative w-20 h-20 rounded-lg overflow-hidden border border-slate-200 group">
                         <img src={img} className="w-full h-full object-cover" />
                         <button onClick={()=>removeImage(i, 'prompt')} className="absolute top-0 right-0 bg-red-500 text-white p-0.5 rounded-bl opacity-0 group-hover:opacity-100 transition"><Trash2 className="w-3 h-3"/></button>
                      </div>
                    ))}
                    <div onClick={()=>promptInputRef.current.click()} className="w-20 h-20 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center cursor-pointer hover:bg-slate-100 text-slate-400">
                       <Plus className="w-6 h-6"/>
                    </div>
                    <input type="file" ref={promptInputRef} multiple onChange={(e)=>handleImageSelect(e, 'prompt')} accept="image/*" className="hidden" />
                 </div>
               ) : (
                 <textarea 
                    className="w-full h-[200px] p-4 bg-white/60 border border-slate-200 rounded-2xl text-sm outline-none focus:border-teal-400" 
                    placeholder="请在此输入题目要求..." 
                    value={promptTextRaw}
                    onChange={e=>setPromptTextRaw(e.target.value)}
                 />
               )}
               <p className="text-xs text-slate-400">建议上传题目以检测跑题。</p>
            </div>

            <div className="space-y-3">
               <div className="flex justify-between items-center">
                 <h4 className="font-bold text-slate-700 flex items-center"><Edit3 className="w-4 h-4 mr-2 text-teal-600"/> 作文内容 (必填)</h4>
                 <div className="flex bg-white/50 rounded-lg p-1 text-xs">
                    <button onClick={()=>setEssayInputMode('image')} className={`px-2 py-1 rounded ${essayInputMode==='image'?'bg-white shadow text-teal-600':'text-slate-400'}`}>图片</button>
                    <button onClick={()=>setEssayInputMode('text')} className={`px-2 py-1 rounded ${essayInputMode==='text'?'bg-white shadow text-teal-600':'text-slate-400'}`}>文本</button>
                 </div>
               </div>

               {essayInputMode === 'image' ? (
                 <div className="bg-white/60 border-2 border-dashed border-teal-200/50 rounded-2xl min-h-[200px] p-4 flex flex-wrap gap-2 relative">
                    {essayImages.map((img, i) => (
                      <div key={i} className="relative w-24 h-24 rounded-lg overflow-hidden border border-slate-200 group shadow-sm">
                         <img src={img} className="w-full h-full object-cover" />
                         <button onClick={()=>removeImage(i, 'essay')} className="absolute top-0 right-0 bg-red-500 text-white p-1 rounded-bl opacity-0 group-hover:opacity-100 transition"><Trash2 className="w-4 h-4"/></button>
                      </div>
                    ))}
                    <div onClick={()=>essayInputRef.current.click()} className="w-24 h-24 rounded-lg border border-teal-200 bg-teal-50 flex flex-col items-center justify-center cursor-pointer hover:bg-teal-100 text-teal-500 transition">
                       <ImagePlus className="w-8 h-8 mb-1"/>
                       <span className="text-xs font-bold">添加图片</span>
                    </div>
                    <input type="file" ref={essayInputRef} multiple onChange={(e)=>handleImageSelect(e, 'essay')} accept="image/*" className="hidden" />
                 </div>
               ) : (
                  <textarea 
                    className="w-full h-[200px] p-4 bg-white/60 border border-slate-200 rounded-2xl text-sm outline-none focus:border-teal-400" 
                    placeholder="请在此输入您的作文..." 
                    value={essayTextRaw}
                    onChange={e=>setEssayTextRaw(e.target.value)}
                 />
               )}
               <p className="text-xs text-slate-400">支持多张连续拍摄。</p>
            </div>
          </div>
          
          <button onClick={startProcess} className="w-full py-4 bg-gradient-to-r from-teal-500 to-emerald-500 text-white rounded-xl font-bold hover:shadow-lg hover:shadow-teal-200 transition-all transform active:scale-[0.99] flex items-center justify-center text-lg mt-6">
             <ScanLine className="w-5 h-5 mr-2"/> 
             {essayInputMode === 'text' && promptInputMode === 'text' ? '直接开始分析' : '开始识别与分析'}
          </button>
        </div>
      )}

      {step === 'ocr_processing' && (
        <div className="h-96 flex flex-col items-center justify-center text-center">
          <Loader2 className="w-12 h-12 text-indigo-600 animate-spin mb-4"/>
          <h3 className="text-xl font-bold">正在处理...</h3>
          <p className="text-slate-500 text-sm mt-2">{essayInputMode === 'image' ? '正在识别图片内容' : '正在准备文本'}</p>
        </div>
      )}

      {step === 'confirm_text' && (
        <div className="space-y-6 animate-in slide-in-from-bottom-4">
          <div className="bg-white/90 backdrop-blur-xl p-6 rounded-[2rem] shadow-sm border border-white/50">
             <h3 className="font-bold text-sm mb-3 flex items-center text-slate-500 uppercase tracking-wider">题目内容 (Topic)</h3>
             <textarea 
               className="w-full h-24 p-4 bg-slate-50 border border-slate-200 rounded-xl text-sm font-sans leading-relaxed focus:ring-2 focus:ring-slate-300 transition outline-none resize-none" 
               value={finalTopicText} onChange={e=>setFinalTopicText(e.target.value)} placeholder="未提供题目..."
             />
          </div>

          <div className="bg-white/90 backdrop-blur-xl p-6 rounded-[2rem] shadow-2xl shadow-slate-200/50 border border-white/50">
            <h3 className="font-bold text-lg mb-4 flex items-center text-slate-700"><ScanLine className="mr-2 text-teal-500"/> 作文内容 (Content)</h3>
            <textarea 
              className="w-full h-64 p-5 bg-slate-50/50 border border-slate-200/50 rounded-2xl mb-6 text-lg font-sans leading-relaxed focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 transition outline-none resize-none" 
              value={ocrText} onChange={e=>setOcrText(e.target.value)}
            />
            <button onClick={runAnalysis} className="w-full py-4 bg-gradient-to-r from-teal-500 to-emerald-500 text-white rounded-xl font-bold hover:shadow-lg hover:shadow-teal-200 transition-all transform active:scale-[0.98] flex items-center justify-center text-lg">
              <Sparkles className="w-5 h-5 mr-2"/> 开始深度精批
            </button>
          </div>
        </div>
      )}

      {step === 'analyze_processing' && (
        <div className="h-96 flex flex-col items-center justify-center text-center">
          <div className="w-20 h-20 border-4 border-indigo-100 border-t-indigo-500 rounded-full animate-spin mb-6"></div>
          <h3 className="text-xl font-bold text-slate-800">正在对比题目与文章...（有点慢多等会吧）</h3>
          <p className="text-slate-400 text-sm mt-2">DeepSeek 正在进行逻辑协同性分析</p>
        </div>
      )}

      {step === 'result' && result && (
        <div className="space-y-8">
          <div className="bg-white/80 backdrop-blur-xl rounded-[2rem] p-8 shadow-xl shadow-slate-200/50 border border-white/50 flex justify-between items-center relative overflow-hidden">
            <div className="absolute top-0 right-0 w-64 h-64 bg-gradient-to-br from-teal-50/50 to-emerald-50/50 rounded-full blur-3xl -mr-16 -mt-16 pointer-events-none"></div>
            <div className="relative z-10">
              <div className="text-xs text-slate-400 uppercase tracking-widest font-bold mb-1">得分 / 满分{selectedExam.maxScore}</div>
              <div className="text-6xl font-black text-transparent bg-clip-text bg-gradient-to-r from-teal-600 to-emerald-600 flex items-baseline">
                {result.score} <span className="text-2xl text-slate-300 ml-2 font-medium">/ {selectedExam.maxScore}</span>
              </div>
            </div>
            <div className="flex gap-4 md:gap-8 text-center relative z-10">
              {Object.entries(result.dimensions || {}).slice(0,3).map(([k,v]) => (
                <div key={k}>
                    <div className="text-xl md:text-2xl font-bold text-slate-700">{v}</div>
                    <div className="text-[10px] md:text-xs text-slate-400 font-bold uppercase mt-1 truncate max-w-[60px]">{k.split('_')[0]}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-center bg-white/40 p-1.5 rounded-2xl w-fit mx-auto backdrop-blur-md border border-white/50">
            {['polished', 'visual', 'highlights', 'report'].map(tab => (
              <button key={tab} onClick={()=>setActiveTab(tab)} 
                className={`px-4 md:px-6 py-2.5 rounded-xl text-sm font-bold transition-all ${activeTab===tab ? 'bg-white text-teal-700 shadow-md shadow-slate-200/50' : 'text-slate-400 hover:text-slate-600'}`}>
                {tab==='polished'?'逐句精修':tab==='visual'?'红笔批改':tab==='highlights'?'你的佳句':'总评报告'}
              </button>
            ))}
          </div>

          {activeTab === 'polished' && (
            <div className="space-y-6">
              <div className="flex items-center text-sm text-indigo-700 bg-indigo-50/60 p-4 rounded-2xl border border-indigo-100/50 backdrop-blur-sm">
                <Target className="w-5 h-5 mr-3 shrink-0"/>
                <span>已为您生成了 <strong>{result.sentenceAnalysis?.length}</strong> 组定制化改写方案。</span>
              </div>
              {result.sentenceAnalysis?.map((item, idx) => (
                <div key={idx} className={`bg-white/70 backdrop-blur-md rounded-2xl shadow-sm border overflow-hidden transition hover:shadow-md hover:bg-white/90 ${item.hasError ? 'border-red-100 ring-1 ring-red-50' : 'border-white/60'}`}>
                  <div className={`px-5 py-3 flex justify-between items-center text-xs font-bold uppercase tracking-wider ${item.hasError ? 'bg-red-50/50 text-red-600' : 'bg-slate-50/50 text-slate-400'}`}>
                    <span>Sentence {idx + 1}</span>
                    {item.hasError && <span className="flex items-center bg-white/80 px-2 py-1 rounded-md shadow-sm border border-red-100"><AlertTriangle className="w-3 h-3 mr-1.5"/> {item.errorDetail || "待优化"}</span>}
                  </div>
                  <div className="p-6">
                    <div className="mb-6">
                      <p className={`text-lg font-sans leading-relaxed ${item.hasError ? 'text-red-900/80 bg-red-50/30 p-3 rounded-lg border border-red-50' : 'text-slate-700'}`}>{safeRender(item.original)}</p>
                      {item.reason && <p className="text-xs text-amber-700 mt-3 flex items-start bg-amber-50/50 p-2.5 rounded-lg border border-amber-50/50"><MessageSquare className="w-3 h-3 mr-2 mt-0.5 shrink-0 text-amber-500"/> {safeRender(item.reason)}</p>}
                    </div>
                    <div className="grid gap-4 pt-6 border-t border-slate-100/50">
                      {item.options?.map((opt, i) => (
                        <div key={i} className="group p-4 rounded-xl hover:bg-slate-50/80 transition cursor-default relative">
                           <div className="mb-2">
                              <span className={`px-2.5 py-1 rounded-lg text-[10px] font-bold text-white shadow-sm inline-block ${i===0 ? 'bg-indigo-400' : i===1 ? 'bg-emerald-400' : 'bg-violet-400'}`}>
                                {opt.type}
                              </span>
                           </div>
                           <div className="pl-4 border-l-2 border-slate-100">
                              <p className="text-slate-800 font-medium text-base leading-relaxed">{safeRender(opt.text)}</p>
                              {opt.vocab && opt.vocab.length > 0 && (
                                <div className="mt-2 flex flex-wrap gap-2">
                                  {opt.vocab.map((v, k) => (
                                     <span key={k} className="text-[10px] bg-white px-1.5 py-0.5 rounded border border-slate-200 text-slate-500">
                                       <b>{v.word}</b>: {v.mean}
                                     </span>
                                  ))}
                                </div>
                              )}
                           </div>
                           <button onClick={()=>navigator.clipboard.writeText(opt.text)} className="absolute top-4 right-4 opacity-0 group-hover:opacity-100 text-slate-300 hover:text-teal-600 transition bg-white p-2 rounded-lg shadow-sm border border-slate-100"><Copy className="w-4 h-4"/></button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'visual' && <VisualCorrectionView text={ocrText} annotations={result.annotations} correctedText={result.sentenceAnalysis?.map(s => s.options[1]?.text || s.options[0]?.text).join(' ')} />}

          {activeTab === 'highlights' && (
             <div className="space-y-6">
                {!result.highlights || result.highlights.length === 0 ? (
                  <div className="bg-white/80 backdrop-blur-xl p-12 rounded-[2rem] text-center text-slate-400">
                    <Target className="w-12 h-12 mx-auto mb-4 opacity-20"/>
                    <p>本次未发现特别出彩的句子，继续加油！</p>
                  </div>
                ) : (
                  result.highlights.map((high, idx) => (
                    <div key={idx} className="bg-white/80 backdrop-blur-xl rounded-[2rem] p-8 shadow-xl shadow-amber-500/10 border border-amber-100 relative overflow-hidden group hover:scale-[1.01] transition-transform">
                      <div className="absolute -top-10 -right-10 w-32 h-32 bg-amber-100 rounded-full blur-3xl opacity-50 group-hover:opacity-80 transition"></div>
                      <div className="relative z-10">
                        <div className="flex items-center gap-2 mb-4">
                          <div className="bg-amber-100 text-amber-600 p-2 rounded-xl">
                            <Star className="w-5 h-5 fill-amber-500"/>
                          </div>
                          <span className="text-amber-800 font-bold text-sm tracking-wide">HIGHLIGHT {idx + 1}</span>
                        </div>
                        <p className="text-xl font-sans text-slate-800 font-medium leading-relaxed mb-6 pl-4 border-l-4 border-amber-300">
                          {safeRender(high.text)}
                        </p>
                        <div className="bg-amber-50/50 rounded-xl p-5 border border-amber-100/50 space-y-4">
                           <div className="flex gap-3">
                              <MessageSquare className="w-4 h-4 text-amber-500 shrink-0 mt-1"/>
                              <div>
                                <div className="text-xs text-amber-500 font-bold uppercase mb-1">Why it's good</div>
                                <p className="text-slate-600 text-sm leading-relaxed">{safeRender(high.reason)}</p>
                              </div>
                           </div>
                           {high.levelUp && (
                             <div className="flex gap-3 pt-3 border-t border-amber-200/30">
                                <TrendingUp className="w-4 h-4 text-emerald-500 shrink-0 mt-1"/>
                                <div>
                                  <div className="text-xs text-emerald-500 font-bold uppercase mb-1">Level Up</div>
                                  <p className="text-slate-700 font-medium">{safeRender(high.levelUp)}</p>
                                </div>
                             </div>
                           )}
                           {high.advancedWords && high.advancedWords.length > 0 && (
                             <div className="flex flex-wrap gap-2 pt-2">
                               {high.advancedWords.map((w,i) => (
                                 <span key={i} className="bg-white text-slate-500 text-xs px-2 py-1 rounded-md border border-amber-100 shadow-sm">
                                   {w}
                                 </span>
                               ))}
                             </div>
                           )}
                        </div>
                      </div>
                    </div>
                  ))
                )}
             </div>
          )}
          
          {activeTab === 'report' && (
            <div className="space-y-6">
              <div className="bg-white/80 backdrop-blur-xl p-8 rounded-[2rem] shadow-xl shadow-slate-200/50 border border-white/50">
                <h3 className="font-bold mb-6 flex items-center text-xl text-slate-800"><GraduationCap className="mr-3 text-indigo-500"/> 综合点评</h3>
                <p className="text-slate-600 leading-relaxed text-lg font-sans whitespace-pre-line">{safeRender(result.report?.summary)}</p>
                {/* 新增：心路历程分析 */}
                {result.report?.mental_analysis && (
                  <div className="mt-6 pt-6 border-t border-slate-100">
                    <h4 className="font-bold text-sm text-slate-500 uppercase mb-3 flex items-center"><Target className="w-4 h-4 mr-2"/> 逻辑脉络与心路诊断</h4>
                    <p className="text-slate-600 text-sm leading-relaxed italic bg-slate-50 p-4 rounded-xl">{safeRender(result.report.mental_analysis)}</p>
                  </div>
                )}
              </div>
              <div className="bg-gradient-to-br from-indigo-50 to-white p-8 rounded-[2rem] border border-indigo-100/50">
                <h3 className="font-bold text-indigo-900 mb-6 flex items-center text-lg"><Target className="mr-3 text-indigo-500"/> 提分建议</h3>
                <ul className="space-y-4">{result.report?.actionPlan?.map((p,i)=>(
                  <li key={i} className="flex items-start text-indigo-800 font-medium bg-white/60 p-3 rounded-xl border border-indigo-50">
                    <div className="bg-indigo-100 text-indigo-600 w-6 h-6 rounded-full flex items-center justify-center mr-3 text-xs font-bold shrink-0 mt-0.5">{i+1}</div>{safeRender(p)}
                  </li>
                ))}</ul>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const SentencePolisher = ({ onBack, config }) => {
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const { addToast } = useToast();

  const handlePolish = async () => {
    if (!input.trim()) return addToast("请输入内容", "error");
    setLoading(true);
    try {
      const res = await apiSentencePolish(input, config);
      setResult(res);
    } catch (e) { addToast("润色失败: " + e.message, "error"); }
    setLoading(false);
  };

  return (
    <div className="animate-in slide-in-from-right duration-500 relative z-10">
      <button onClick={onBack} className="mb-6 flex items-center text-slate-400 hover:text-teal-600 font-medium"><ChevronLeft className="w-5 h-5 mr-1"/>返回</button>
      <div className="bg-white/80 backdrop-blur-xl p-8 rounded-[2rem] shadow-2xl shadow-slate-200/50 border border-white/50 mb-10">
        <h2 className="text-2xl font-bold text-slate-800 mb-6 flex items-center"><Feather className="w-6 h-6 mr-3 text-teal-500"/>金句润色</h2>
        <div className="relative group">
          <textarea className="w-full h-40 p-6 bg-slate-50/50 border border-slate-200/50 rounded-2xl focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 outline-none resize-none text-slate-700 transition text-lg" 
            placeholder="输入中文或英文句子..." value={input} onChange={e=>setInput(e.target.value)} />
          <button onClick={handlePolish} disabled={loading} className="absolute bottom-4 right-4 bg-teal-500 text-white p-3 rounded-xl hover:bg-teal-600 disabled:opacity-50 flex items-center shadow-lg shadow-teal-200 transition-all transform active:scale-95">
            {loading ? <Loader2 className="w-5 h-5 animate-spin"/> : <Send className="w-5 h-5"/>}
            <span className="ml-2 font-bold text-sm">开始润色</span>
          </button>
        </div>
      </div>
      {result && result.versions && (
        <div className="space-y-6">
          {result.versions.map((v,i)=>(
            <div key={i} className="bg-white/80 backdrop-blur-md p-6 rounded-2xl border border-white/60 shadow-sm relative overflow-hidden transition hover:shadow-lg hover:-translate-y-1 group">
              <div className={`absolute left-0 top-0 bottom-0 w-1.5 ${['bg-indigo-400','bg-emerald-400','bg-violet-400'][i]}`}></div>
              <div className="flex justify-between items-center mb-3 pl-4">
                <span className={`text-xs font-bold uppercase tracking-wider px-3 py-1 rounded-full ${i === 0 ? 'bg-indigo-50 text-indigo-600' : i === 1 ? 'bg-emerald-50 text-emerald-600' : 'bg-violet-50 text-violet-600'}`}>
                  {v.style}
                </span>
                <button 
                  onClick={() => {
                      navigator.clipboard.writeText(v.english || v.text);
                      addToast("English copied!", "success");
                  }}
                  className="text-slate-300 hover:text-teal-600 opacity-0 group-hover:opacity-100 transition p-2 bg-slate-50 rounded-lg"
                  title="Copy English"
                >
                  <Copy className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-3 pl-4">
                <p className="text-xl font-sans text-slate-800 leading-relaxed font-medium">{v.english || v.text}</p>
                <p className="text-base text-slate-500 font-light leading-relaxed border-l-2 border-slate-100 pl-4 italic">{v.chinese || "暂无翻译"}</p>
              </div>
              <p className="text-xs text-slate-400 mt-4 pl-4 pt-3 border-t border-slate-100">{v.desc}</p>
            </div>
          ))}
          <div className="bg-indigo-50/80 backdrop-blur-sm p-6 rounded-2xl text-sm text-indigo-800 border border-indigo-100/50 leading-loose">
            <h4 className="font-bold mb-3 flex items-center text-indigo-900"><Lightbulb className="w-5 h-5 mr-2 text-amber-500"/>深度解析</h4>
            {result.analysis}
          </div>
        </div>
      )}
    </div>
  );
};

const App = () => {
  const [view, setView] = useState('home');
  // 🔴 纯净 URL，无 Markdown，强力清洗本地缓存
  const [config, setConfig] = useState({ 
    apiKey: "", 
    baseURL: "https://api.deepseek.com/chat/completions", 
    model: "deepseek-chat" 
  });
  const [showSettings, setShowSettings] = useState(false);
  const [showDonate, setShowDonate] = useState(false);
  const [showAnnouncement, setShowAnnouncement] = useState(true);
  const [showMessageBoard, setShowMessageBoard] = useState(false);
  const [userProfile, setUserProfile] = useState({ nick: '', isDev: false });

  useEffect(() => {
    const saved = sessionStorage.getItem('open_essay_config');
    if (saved) {
      try {
          const parsed = JSON.parse(saved);
          // 强力清洗本地缓存：如果发现 [url](url) 这种烂格式，直接重置
          if (parsed.baseURL && (parsed.baseURL.includes('[') || parsed.baseURL.includes(')'))) {
            parsed.baseURL = "https://api.deepseek.com/chat/completions";
          }
          setConfig(parsed);
      } catch(e) { sessionStorage.removeItem('open_essay_config'); }
    }
    const savedProfile = localStorage.getItem('user_profile');
    if (savedProfile) setUserProfile(JSON.parse(savedProfile));
  }, []);

  const saveConfig = (newConfig) => {
    // 保存前再洗一次，确保万无一失
    if (newConfig.baseURL.includes('[')) newConfig.baseURL = "https://api.deepseek.com/chat/completions";
    setConfig(newConfig);
    sessionStorage.setItem('open_essay_config', JSON.stringify(newConfig));
  };

  const Header = () => (
    <header className="bg-white/80 backdrop-blur-xl sticky top-0 z-50 px-6 h-16 flex items-center justify-between border-b border-slate-100/50">
      <div className="flex items-center gap-3 cursor-pointer group" onClick={()=>setView('home')}>
        <div className="bg-gradient-to-tr from-teal-500 to-emerald-500 p-2 rounded-xl shadow-lg shadow-teal-200 group-hover:scale-105 transition-transform"><PenTool className="w-5 h-5 text-white"/></div>
        <span className="font-bold text-xl text-slate-800 tracking-tight font-serif-sc">地学网</span>
      </div>
      <button onClick={()=>setShowSettings(true)} className="p-2.5 text-slate-400 hover:text-teal-600 hover:bg-teal-50 rounded-full transition"><Settings className="w-5 h-5"/></button>
    </header>
  );

  return (
    <ToastProvider>
      {/* 动态背景 */}
      <AuroraBackground />
      <div className="min-h-screen font-sans flex flex-col selection:bg-teal-200 selection:text-teal-900 relative">
        <Header />
        {showSettings && <SettingsModal config={config} onSave={saveConfig} onClose={()=>setShowSettings(false)} />}
        
        {/* 公告弹窗 (首次进入或刷新时显示) */}
        {showAnnouncement && view === 'home' && <AnnouncementModal onClose={() => setShowAnnouncement(false)} />}
        {showMessageBoard && <MessageBoard onClose={() => setShowMessageBoard(false)} userProfile={userProfile} setUserProfile={setUserProfile} />}

        <main className="flex-1 max-w-5xl mx-auto w-full px-4 py-8 relative z-10">
          {view === 'home' && (
            <div className="grid md:grid-cols-2 gap-8 mt-12 animate-in fade-in zoom-in duration-500">
              <div onClick={()=>setView('essay')} className="bg-white/60 backdrop-blur-xl p-10 rounded-[2.5rem] shadow-2xl shadow-slate-200/50 hover:-translate-y-2 transition-all cursor-pointer border border-white/50 group relative overflow-hidden">
                <div className="absolute top-0 right-0 w-40 h-40 bg-indigo-100 rounded-full blur-3xl -mr-20 -mt-20 group-hover:bg-indigo-200 transition-colors"></div>
                <div className="relative z-10">
                  <div className="w-16 h-16 bg-white rounded-2xl flex items-center justify-center mb-8 text-indigo-500 shadow-md group-hover:scale-110 transition-transform duration-300"><FileImage className="w-8 h-8"/></div>
                  <h3 className="text-3xl font-bold mb-3 text-slate-800">作文精批</h3>
                  <p className="text-slate-500 mb-8 leading-relaxed">拍照上传，全量逐句精修。<br/>OCR + DeepSeek 双引擎驱动。</p>
                  <span className="text-indigo-600 font-bold flex items-center group-hover:translate-x-2 transition-transform">立即开始 <ArrowRight className="w-5 h-5 ml-2"/></span>
                </div>
              </div>
              <div onClick={()=>setView('sentence')} className="bg-white/60 backdrop-blur-xl p-10 rounded-[2.5rem] shadow-2xl shadow-slate-200/50 hover:-translate-y-2 transition-all cursor-pointer border border-white/50 group relative overflow-hidden">
                <div className="absolute top-0 right-0 w-40 h-40 bg-emerald-100 rounded-full blur-3xl -mr-20 -mt-20 group-hover:bg-emerald-200 transition-colors"></div>
                <div className="relative z-10">
                  <div className="w-16 h-16 bg-white rounded-2xl flex items-center justify-center mb-8 text-emerald-500 shadow-md group-hover:scale-110 transition-transform duration-300"><Sparkles className="w-8 h-8"/></div>
                  <h3 className="text-3xl font-bold mb-3 text-slate-800">金句润色</h3>
                  <p className="text-slate-500 mb-8 leading-relaxed">中英双语对照。<br/>把你想写的句子或者想表达的意思写出来（中英文都行），可以帮你润色</p>
                  <span className="text-emerald-600 font-bold flex items-center group-hover:translate-x-2 transition-transform">去润色 <ArrowRight className="w-5 h-5 ml-2"/></span>
                </div>
              </div>
            </div>
          )}
          {view === 'essay' && <EssayGrader onBack={()=>setView('home')} config={config} setConfig={setConfig}/>}
          {view === 'sentence' && <SentencePolisher onBack={()=>setView('home')} config={config}/>}
        </main>

        <footer className="py-8 relative z-10 max-w-5xl mx-auto w-full px-4">
          <div className="text-center text-xs text-slate-400/80 font-medium tracking-wider select-none mb-6">
            不知道该写什么捏
          </div>
          
          <div className="text-left flex flex-col gap-3 items-start pl-2">
            <button 
               onClick={() => setShowMessageBoard(true)}
               className="group flex items-center gap-2 text-sm font-bold text-indigo-600 bg-indigo-50 px-4 py-3 rounded-xl hover:bg-indigo-100 transition-colors shadow-sm w-full md:w-auto justify-center"
            >
              <MessageCircle className="w-5 h-5 group-hover:scale-110 transition-transform"/>
              <span>留言板</span>
            </button>
            <div className="flex gap-3 w-full md:w-auto">
               <button onClick={() => setShowAnnouncement(true)} className="flex-1 group flex items-center justify-center gap-2 text-xs font-bold text-amber-600 bg-amber-50 px-3 py-2 rounded-lg hover:bg-amber-100 transition-colors"><Megaphone className="w-3 h-3"/><span>查看公告</span></button>
               {donationImage && <button onClick={() => setShowDonate(true)} className="flex-1 group flex items-center justify-center gap-2 text-xs font-bold text-rose-500 bg-rose-50 px-3 py-2 rounded-lg hover:bg-rose-100 transition-colors"><Heart className="w-3 h-3 fill-current"/><span>捐赠开发者</span></button>}
            </div>
          </div>
        </footer>

        {showDonate && <DonateModal onClose={() => setShowDonate(false)} />}
      </div>
    </ToastProvider>
  );
};

export default App;