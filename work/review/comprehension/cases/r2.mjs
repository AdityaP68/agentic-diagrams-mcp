const R="/Users/adityaprakash/trial-repos";
const n=(id,label,extra={})=>({id,label,...extra});
const e=(source,target,label,extra={})=>({source,target,label,...extra});
const J=(o)=>({version:1,directed:true,...o});
const ALL=[
{id:"auth-grocery-context/exec",tool:"render_graph",args:{name:"grocery-exec",rankdir:"LR",graph:J({
 nodes:[n("shop","Shoppers",{kind:"person"}),n("pick","Store pickers",{kind:"person"}),n("sup","Support agents",{kind:"person"}),
  n("fc","FreshCart: online grocery platform",{kind:"system"}),
  n("pay","Payment provider",{kind:"external",group:"p"}),n("del","Delivery partner (riskiest)",{kind:"external",group:"p"}),n("loy","Loyalty program",{kind:"external",group:"p"}),n("inv","Store inventory system",{kind:"external",group:"p"}),n("notif","Notification service",{kind:"external"})],
 edges:[e("shop","fc","order, track"),e("pick","fc","pick lists"),e("sup","fc","support"),e("fc","pay","charge, refund"),e("fc","del","hand over orders"),e("del","fc","status"),e("fc","loy","award points"),e("inv","fc","stock"),e("fc","notif","updates")],
 groups:[{id:"p",label:"Four partners every order depends on"}]})}},
{id:"auth-grocery-context/engineer",tool:"render_graph",args:{name:"grocery-eng",rankdir:"LR",graph:J({
 nodes:[n("shop","Shopper (web, mobile app)",{kind:"person"}),n("pick","Store picker (handheld app)",{kind:"person"}),n("sup","Support agent (back-office web)",{kind:"person"}),
  n("fc","FreshCart platform",{kind:"system"}),
  n("pay","Payment provider",{kind:"external"}),n("del","Delivery partner",{kind:"external"}),n("loy","Loyalty program",{kind:"external"}),n("inv","Store inventory system (stores' IT)",{kind:"external"}),n("notif","Email and push notification service",{kind:"external"})],
 edges:[e("shop","fc","place and track orders"),e("pick","fc","pick lists / substitutions"),e("sup","fc","handle cases"),e("fc","pay","charge, refund (card)"),e("fc","del","book slots, hand over orders"),e("del","fc","delivery status"),e("fc","loy","award points"),e("fc","inv","poll stock every 5 min"),e("fc","notif","order updates")]})}},
{id:"auth-order-service",tool:"render_graph",args:{name:"order-platform",rankdir:"LR",graph:J({
 nodes:[n("web","Web shop (React SPA)",{group:"pub"}),n("gw","API gateway",{group:"dmz"}),
  n("ord","Order service",{group:"int"}),n("pays","Payment service",{group:"int"}),n("invs","Inventory service",{group:"int"}),n("wf","Workflow engine (BPMN approval)",{group:"int"}),n("bus","Event broker (topics)",{group:"int"}),n("odb","Order DB (PostgreSQL)",{group:"int"}),n("idb","Inventory DB (PostgreSQL)",{group:"int"}),n("wh","Reporting warehouse",{group:"int"}),
  n("pp","Payment provider",{group:"ext"}),n("idp","Identity provider (OIDC)",{group:"ext"})],
 edges:[e("web","gw","HTTPS"),e("gw","ord","REST"),e("ord","wf","REST: start process"),
  e("ord","bus","order.created (async)"),e("bus","invs","order.created (async)"),e("invs","bus","stock.reserved / failed (async)"),e("bus","pays","stock.reserved (async)"),e("pays","pp","charge (sync)"),e("pays","bus","payment.captured / failed (async)"),e("bus","ord","payment.*, stock.failed (async)"),
  e("ord","odb","owns"),e("invs","idb","owns"),e("odb","wh","nightly batch"),e("web","idp","login (OIDC)")],
 groups:[{id:"pub",label:"Public zone"},{id:"dmz",label:"DMZ"},{id:"int",label:"Internal network"},{id:"ext",label:"External"}]})}},
{id:"auth-checkout-sequence",tool:"render_diagram",args:{name:"checkout",kind:"sequence",spec:{title:"Checkout with payment failure and retry",
 participants:[{id:"sh",label:"Shopper"},{id:"web",label:"Web shop"},{id:"gw",label:"API gateway"},{id:"ord",label:"Order service"},{id:"bus",label:"Event broker"},{id:"pay",label:"Payment service"},{id:"pp",label:"Payment provider"}],
 messages:[{from:"sh",to:"web",text:"click pay"},{from:"web",to:"gw",text:"POST order"},{from:"gw",to:"ord",text:"create order"},{from:"ord",to:"ord",text:"save PENDING"},{from:"ord",to:"bus",text:"order.created",kind:"async"},{from:"ord",to:"web",text:"202 + order id",kind:"reply"},
  {from:"bus",to:"pay",text:"order.created",kind:"async"},{from:"pay",to:"pp",text:"charge (timeout 10 s)"},
  {from:"pp",to:"pay",text:"approved",kind:"reply"},{from:"pay",to:"bus",text:"payment.captured",kind:"async"},{from:"bus",to:"ord",text:"payment.captured",kind:"async"},{from:"ord",to:"ord",text:"mark PAID"},{from:"web",to:"ord",text:"poll status"},{from:"web",to:"sh",text:"confirmation",kind:"reply"},
  {from:"pp",to:"pay",text:"declined",kind:"reply"},{from:"pay",to:"bus",text:"payment.failed",kind:"async"},{from:"bus",to:"ord",text:"payment.failed",kind:"async"},{from:"ord",to:"ord",text:"mark PAYMENT_FAILED"},{from:"web",to:"sh",text:"payment declined, try another card",kind:"reply"},
  {from:"pay",to:"pp",text:"retry 1 after 1 s, retry 2 after 4 s"},{from:"pay",to:"bus",text:"payment.failed (reason timeout)",kind:"async"}],
 notes:[{over:["pay","pp"],text:"HAPPY PATH above",after:0},{over:["pp","pay"],text:"FAILURE: provider declines",after:14},{over:["pay","pp"],text:"TIMEOUT: no answer in 10 s",after:19}]}}},
{id:"auth-purchase-approval",tool:"render_graph",args:{name:"approval",rankdir:"LR",graph:J({
 nodes:[n("s","Start: submit request",{kind:"start",group:"req"}),n("rev","Revise or cancel request",{group:"req"}),n("rn","Notified: rejected",{group:"req"}),n("endr","End: request rejected",{group:"req"}),
  n("bud","Check cost centre budget",{group:"sys"}),n("g1","Over budget?",{kind:"gateway",group:"sys"}),n("g2","Amount >= 5,000 EUR?",{kind:"gateway",group:"sys"}),n("po","Create purchase order and send to supplier (can fail: manual queue)",{group:"sys"}),n("endp","End: purchase order sent",{group:"sys"}),
  n("lm","Line manager approves? (SLA 2d, reminder, escalate day 5)",{group:"glm"}),n("fin","Finance approves? (SLA 2d, reminder, escalate day 5)",{group:"gfin"})],
 edges:[e("s","bud"),e("bud","g1"),e("g1","rev","yes"),e("rev","bud","revise"),e("g1","g2","no"),e("g2","lm","< 5,000 / >= 5,000"),e("lm","fin","approved, >= 5,000"),e("lm","po","approved, < 5,000"),e("fin","po","approved"),e("lm","rn","rejected"),e("fin","rn","rejected"),e("rn","endr"),e("po","endp")],
 groups:[{id:"req",label:"Lane: Requester"},{id:"sys",label:"Lane: Procurement system"},{id:"glm",label:"Lane: Line manager"},{id:"gfin",label:"Lane: Finance"}]})}},
{id:"auth-event-mesh",tool:"render_graph",args:{name:"event-mesh",rankdir:"LR",graph:J({
 nodes:[n("ps","Order service"),n("pys","Payment service"),n("is","Inventory service"),n("ss","Shipping service"),
  n("t1","order/created, order/cancelled",{group:"bus"}),n("t2","payment/captured, payment/failed",{group:"bus"}),n("t3","stock/reserved, stock/failed",{group:"bus"}),n("t4","shipment/dispatched",{group:"bus"}),
  n("q1","Q inventory",{group:"q"}),n("q2","Q payment",{group:"q"}),n("q3","Q order",{group:"q"}),n("q4","Q notification",{group:"q"}),n("q5","Q analytics (wildcard)",{group:"q"}),
  n("ns","Notification service"),n("al","Analytics loader"),n("dlq","Dead-letter queue per queue (after 3 retries)",{group:"q"})],
 edges:[e("ps","t1"),e("pys","t2"),e("is","t3"),e("ss","t4"),e("t1","q1"),e("t3","q2"),e("t2","q3"),e("t3","q3"),e("t4","q3"),e("t1","q4"),e("t4","q4"),e("t1","q5"),e("t2","q5"),e("t3","q5"),e("t4","q5"),
  e("q1","is"),e("q2","pys"),e("q3","ps"),e("q4","ns"),e("q5","al"),e("q1","dlq","fail x3"),e("q2","dlq","fail x3"),e("q3","dlq","fail x3")].concat([]),
 groups:[{id:"bus",label:"Topics (ordered per order id on order/*)"},{id:"q",label:"Durable queues"}]})}},
];
export default ALL.filter(c=>["auth-grocery-context/engineer","auth-purchase-approval","auth-event-mesh"].includes(c.id));
