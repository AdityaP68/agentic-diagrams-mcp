const T="/Users/adityaprakash/trial-repos/";
export default [
 {id:"call-flask-src",tool:"analyze_calls",args:{path:T+"flask/src",name:"call-flask-src"}},
 {id:"typ-flask-src",tool:"analyze_types",args:{path:T+"flask/src",name:"typ-flask-src"}},
 {id:"call-fwd-wsgi",tool:"analyze_calls",args:{path:T+"flask/src",mode:"forward",entry:"Flask.wsgi_app",depth:3,name:"call-fwd-wsgi"}},
];
