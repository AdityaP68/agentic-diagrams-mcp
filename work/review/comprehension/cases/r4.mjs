const n=(id,label,extra={})=>({id,label,...extra});
const e=(source,target,label)=>label?{source,target,label}:{source,target};
const J=(o)=>({version:1,directed:true,...o});
const vals={"Germany":41.2,"France":33.8,"UK":31.5,"Netherlands":18.9,"Spain":15.1,"Italy":14.7,"Nordics":12.2,"Poland":9.8,"Switzerland":8.6,"Austria":6.1,"Belg+Lux":5.9,"Ireland":4.4,"Portugal":3.2,"Czech+Slovak":2.7};
export default [
{id:"data-revenue-regions",tool:"render_diagram",args:{name:"revenue2",kind:"bar",spec:{title:"Revenue by region, this year (EUR million)",categories:Object.keys(vals),series:[{name:"Revenue",values:Object.values(vals)}],unit:"M",width:1200,height:360}}},
{id:"code-class-model",tool:"analyze_types",args:{name:"petclinic-model2",path:"/Users/adityaprakash/trial-repos/spring-petclinic/src/main/java/org/springframework/samples/petclinic",render:true,mermaid:true,groupBy:"file",externals:false,unresolved:false}},
{id:"auth-purchase-approval",tool:"render_graph",args:{name:"approval2",rankdir:"TB",graph:J({
 nodes:[n("s","Submit request",{kind:"start",group:"gr"}),n("rev","Revise or cancel",{group:"gr"}),n("rn","Rejected: notify requester",{group:"gr"}),
  n("bud","Check budget",{group:"gs"}),n("g1","Over budget?",{group:"gs"}),n("g2","5,000 EUR or more?",{group:"gs"}),n("po","Create purchase order, send to supplier",{group:"gs"}),n("man","Manual queue (creation failed)",{group:"gs"}),
  n("lm","Approve? (2d SLA, reminder, day 5 escalate)",{group:"gm"}),n("fin","Approve? (2d SLA, reminder, day 5 escalate)",{group:"gf"}),
  n("er","End: request rejected"),n("ep","End: purchase order sent")],
 edges:[e("s","bud"),e("bud","g1"),e("g1","rev","yes"),e("rev","bud","revise"),e("g1","g2","no"),e("g2","lm","no"),e("g2","lm","yes, then finance"),e("lm","fin","yes (5,000+)"),e("lm","po","approved (<5,000)"),e("fin","po","approved"),e("lm","rn","rejected"),e("fin","rn","rejected"),e("rn","er"),e("po","ep"),e("po","man","fails")],
 groups:[{id:"gr",label:"Requester"},{id:"gs",label:"Procurement system"},{id:"gm",label:"Line manager"},{id:"gf",label:"Finance"}]})}},
{id:"auth-order-service",tool:"render_graph",args:{name:"order-platform2",rankdir:"TB",graph:J({
 nodes:[n("web","Web shop (React SPA)",{group:"pub"}),n("gw","API gateway",{group:"dmz"}),
  n("ord","Order service",{group:"int"}),n("pays","Payment service",{group:"int"}),n("invs","Inventory service",{group:"int"}),n("wf","Workflow engine (BPMN)",{group:"int"}),n("bus","Event broker",{group:"int"}),n("odb","Order DB",{group:"int"}),n("idb","Inventory DB",{group:"int"}),n("wh","Reporting warehouse",{group:"int"}),
  n("pp","Payment provider",{group:"ext"}),n("idp","Identity provider (OIDC)",{group:"ext"})],
 edges:[e("web","gw","1 HTTPS: place order"),e("gw","ord","2 REST"),e("ord","wf","REST: start process"),e("ord","bus","3 async: order.created"),e("bus","invs","4 async: order.created"),e("invs","bus","5 async: stock.reserved"),e("bus","pays","6 async: stock.reserved"),e("pays","pp","7 sync: charge"),e("pays","bus","8 async: payment.captured"),e("bus","ord","async: payment.*, stock.failed"),e("ord","odb","owns"),e("invs","idb","owns"),e("odb","wh","nightly batch"),e("web","idp","OIDC login")],
 groups:[{id:"pub",label:"Public zone"},{id:"dmz",label:"DMZ"},{id:"int",label:"Internal network"},{id:"ext",label:"External"}]})}},
];
