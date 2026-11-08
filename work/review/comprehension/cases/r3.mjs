const n=(id,label,extra={})=>({id,label,...extra});
const e=(source,target,label)=>label?{source,target,label}:{source,target};
const J=(o)=>({version:1,directed:true,...o});
const vals={"Germany":41.2,"France":33.8,"United Kingdom":31.5,"Netherlands":18.9,"Spain":15.1,"Italy":14.7,"Nordics":12.2,"Poland":9.8,"Switzerland":8.6,"Austria":6.1,"Belgium and Luxembourg":5.9,"Ireland":4.4,"Portugal":3.2,"Czech Republic and Slovakia":2.7};
export default [
{id:"auth-order-lifecycle",tool:"render_graph",args:{name:"order-lifecycle",rankdir:"LR",graph:J({
 nodes:[n("pe","Pending",{kind:"start"}),n("pa","Paid"),n("pf","Payment failed"),n("pi","Picking"),n("re","Ready"),n("od","Out for delivery"),n("de","Delivered (final)",{kind:"final"}),n("ca","Cancelled (final)",{kind:"final"}),n("rf","Refunded (final)",{kind:"final"})],
 edges:[e("pe","pa","payment captured"),e("pe","pf","declined or timed out"),e("pf","pe","shopper retries, within 30 min"),e("pf","ca","30 min without retry (system)"),e("pa","pi","store starts picking"),e("pi","re","all picked or substituted"),e("re","od","driver collects"),e("od","de","driver confirms"),e("pa","ca","shopper cancels (refund)"),e("pi","ca","shopper cancels (refund)"),e("ca","rf","refund completed (if captured)")]})}},
{id:"auth-discount-rules",tool:"render_diagram",args:{name:"discount-rules",kind:"comparison-matrix",spec:{title:"Discount rules, first match wins",columns:["Condition","Discount"],rows:[
 {label:"1 (highest)",cells:["Valid promo code present","Promo discount only, nothing else"]},{label:"2",cells:["First order","10%"]},{label:"3",cells:["Gold tier and basket >= 100 EUR","15%"]},{label:"4",cells:["Gold tier","10%"]},{label:"5",cells:["Silver tier and basket >= 100 EUR","5%"]},{label:"Default",cells:["None of the above","No discount"]}]}}},
{id:"code-request-path",tool:"analyze_calls",args:{name:"flask-request",path:"/Users/adityaprakash/trial-repos/flask/src/flask",mode:"forward",entry:"Flask.wsgi_app",depth:3,render:true}},
{id:"code-class-model",tool:"analyze_types",args:{name:"petclinic-model",path:"/Users/adityaprakash/trial-repos/spring-petclinic/src/main/java/org/springframework/samples/petclinic",render:true}},
{id:"code-compose-stack",tool:"analyze_infra",args:{name:"compose",path:"/Users/adityaprakash/trial-repos/review/spring-petclinic-microservices",kinds:["compose"],render:"both",rankdir:"LR"}},
{id:"data-edit-distance",tool:"render_algorithm_trace",args:{name:"edit-distance",kind:"dp-table",params:{problem:"edit-distance",a:"kitten",b:"sitting"},maxFrames:12}},
{id:"data-revenue-regions",tool:"render_diagram",args:{name:"revenue",kind:"bar",spec:{title:"Revenue by region, this year",categories:Object.keys(vals),series:[{name:"Revenue",values:Object.values(vals)}],unit:"M",yLabel:"EUR million",width:900,height:360}}},
];
