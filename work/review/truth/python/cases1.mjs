const T="/Users/adityaprakash/trial-repos/";
export default [
 {id:"imp-flask",tool:"analyze_imports",args:{path:T+"flask/src/flask",name:"imp-flask"}},
 {id:"imp-fastapi",tool:"analyze_imports",args:{path:T+"review/fastapi/fastapi",name:"imp-fastapi"}},
 {id:"imp-django",tool:"analyze_imports",args:{path:T+"review/djangoproject.com",name:"imp-django"}},
 {id:"call-flask",tool:"analyze_calls",args:{path:T+"flask/src/flask",name:"call-flask"}},
 {id:"call-flask-fwd",tool:"analyze_calls",args:{path:T+"flask/src/flask",mode:"forward",entry:"Flask.wsgi_app",depth:3,name:"call-flask-fwd"}},
 {id:"typ-flask",tool:"analyze_types",args:{path:T+"flask/src/flask",name:"typ-flask"}},
 {id:"typ-django",tool:"analyze_types",args:{path:T+"review/djangoproject.com",name:"typ-django"}},
];
