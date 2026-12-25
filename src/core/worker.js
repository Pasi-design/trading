import {detect} from './strategy.js';
import {replay} from './backtest.js';
self.onmessage=e=>{const {id,type,args}=e.data;try{const value=type==='scan'?detect(...args):replay(...args);self.postMessage({id,value});}catch(error){self.postMessage({id,error:error.message});}};
