import test from 'node:test';
import assert from 'node:assert/strict';
import { ServiceOrderService } from '../src/modules/commerce/service-order-service.js';
import { OperationsService } from '../src/services/operations-service.js';

test('Early checkout prevents a new service order while its booking is still CONFIRMED',async()=>{
  let inserted=false;
  const orders={findByKey:async()=>null,lockOwnedBooking:async()=>({status:'CONFIRMED',checked_out:true}),
    lockService:async()=>({status:'AVAILABLE'}),insert:async()=>{inserted=true;}};
  const service=new ServiceOrderService(orders,{transaction:async work=>work({})});
  await assert.rejects(service.create('owner','new-order',{booking_id:'booking',service_id:'service',quantity:1}),{status:409,code:'BOOKING_NOT_ELIGIBLE'});
  assert.equal(inserted,false);
});
test('A replay after checkout still returns the existing order without a new charge',async()=>{
  const order={id:'original',booking_id:'booking',service_id:'service',quantity:1};
  const service=new ServiceOrderService({findByKey:async()=>order},{transaction:async work=>work({})});
  const result=await service.create('owner','same-key',order);assert.equal(result.replayed,true);assert.equal(result.order.id,'original');
});
test('Discounted transfer across room categories returns a clear policy conflict',async()=>{
  const service=new OperationsService({transferStayRoom:async()=>({outcome:'ROOM_CATEGORY_CHANGE_REQUIRES_APPROVAL'})});
  await assert.rejects(service.transferStayRoom({},{id:'staff',role:'MANAGER'}),{status:409,code:'ROOM_CATEGORY_CHANGE_REQUIRES_APPROVAL'});
});
