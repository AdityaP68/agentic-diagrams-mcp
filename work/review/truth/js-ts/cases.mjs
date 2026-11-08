const H="/Users/adityaprakash/trial-repos", R="/Users/adityaprakash/Documents/Agentic Diagram Generation Plugin";
export default [
 {id:"imp-axios",tool:"analyze_imports",args:{path:H+"/axios/lib",name:"imp-axios"}},
 {id:"imp-express",tool:"analyze_imports",args:{path:H+"/review/express",name:"imp-express"}},
 {id:"imp-nest",tool:"analyze_imports",args:{path:H+"/review/nest/packages/core",name:"imp-nest"}},
 {id:"imp-self",tool:"analyze_imports",args:{path:R+"/src",name:"imp-self"}},
 {id:"calls-express",tool:"analyze_calls",args:{path:H+"/review/express/lib",name:"calls-express"}},
 {id:"calls-self",tool:"analyze_calls",args:{path:R+"/src",name:"calls-self"}},
 {id:"types-self",tool:"analyze_types",args:{path:R+"/src",name:"types-self"}},
];
