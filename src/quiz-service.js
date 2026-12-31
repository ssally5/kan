import {api} from './api-client.js';

export const countQuiz=source=>api('/quiz/count',{method:'POST',body:{source}});
export const generateQuiz=(source,length)=>api('/quiz/generate',{method:'POST',body:{source,length}});
export const getQuizDraft=()=>api('/quiz/draft');
export const saveQuizDraft=(quizId,version,state)=>api('/quiz/draft/save',{method:'POST',body:{quizId,version,state}});
export const deleteQuizDraft=(quizId,version)=>api('/quiz/draft/delete',{method:'POST',body:{quizId,version}});
export const saveQuizFolder=(destination,ids)=>api('/quiz/save-folder',{method:'POST',body:{...destination,ids}});
