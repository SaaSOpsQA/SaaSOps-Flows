import { FlowDataReader } from '../utils/flow-data-reader';

const xmt = FlowDataReader.readFlow('XMT');
console.log('=== XMT FLOW DATA ===');
console.log(JSON.stringify(xmt, null, 2));

const cloud = FlowDataReader.readCloudAccount();
console.log('\n=== CLOUD ACCOUNT ===');
console.log(JSON.stringify(cloud, null, 2));
