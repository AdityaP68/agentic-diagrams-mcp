const R="/Users/adityaprakash/Documents/Agentic Diagram Generation Plugin";
export default [
 {id:"fwd-self",tool:"analyze_calls",args:{path:R+"/src",mode:"forward",entry:"calls/analyze.ts#analyzeCalls",depth:3,name:"fwd-self"}},
 {id:"rev-svg-n",tool:"analyze_calls",args:{path:R+"/src",mode:"reverse",entry:"render/svg.ts#n",depth:1,name:"rev-n"}},
 {id:"rev-valueOf",tool:"analyze_calls",args:{path:R+"/src",mode:"reverse",entry:"fs/tree.ts#valueOf",depth:1,name:"rev-valueOf"}},
];
