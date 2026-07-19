const fs = require('fs');
const content = fs.readFileSync('src/pages/Dashboard.tsx', 'utf8');

// 1. Remove the invalid hook
let newContent = content.replace(/\s*\/\/ Re-trigger sync when shopId becomes available[\s\S]*?\}, \[shopIdState, waJobs\]\);/g, '');

// 2. Fix 'shopId' reference error in processWaJobs
newContent = newContent.replace(/const currentShopId = shopId \|\| localStorage\.getItem\('shop-id'\);/g, `const currentShopId = shopIdState || localStorage.getItem('shop-id');`);

// 3. Extract processWaJobs and the IPC listener
const pStart = newContent.indexOf('const processWaJobs = (newJobs: any[]) => {');
const pEndString = 'setWaJobs(convertedWaJobs);\n    };';
const pEnd = newContent.indexOf(pEndString, pStart) + pEndString.length;

const listenerStart = newContent.indexOf('if (window.electron?.onWhatsappJobs) {', pEnd);
const listenerEndString = 'unsubscribeWhatsapp = window.electron.onWhatsappJobs(processWaJobs);\n    }';
const listenerEnd = newContent.indexOf(listenerEndString, listenerStart) + listenerEndString.length;

const processFunc = newContent.substring(pStart, pEnd);
const listenerBlock = newContent.substring(listenerStart, listenerEnd);

// Remove them from inside the mount useEffect
newContent = newContent.substring(0, pStart) + newContent.substring(pEnd, listenerStart) + newContent.substring(listenerEnd);

// Also remove let unsubscribeWhatsapp: (() => void) | undefined; from inside
newContent = newContent.replace(/\s*let unsubscribeWhatsapp: \(\(\) => void\) \| undefined;/g, '');
// Also remove unsubscribeWhatsapp?.();
newContent = newContent.replace(/\s*unsubscribeWhatsapp\?\.\(\);/g, '');

// Now inject them right BEFORE the mount useEffect!
const mountStart = newContent.indexOf('  useEffect(() => {\n    mountedRef.current = true;');

const injectedBlocks = `
  ${processFunc}

  // Re-trigger sync when shopId becomes available (fixes race condition on startup)
  useEffect(() => {
    if (shopIdState && waJobs.length > 0) {
      processWaJobs(waJobs);
    }
  }, [shopIdState, waJobs]);

  useEffect(() => {
    let unsubscribeWhatsapp: (() => void) | undefined;
    ${listenerBlock}
    return () => {
      if (unsubscribeWhatsapp) unsubscribeWhatsapp();
    };
  }, []);

`;

newContent = newContent.substring(0, mountStart) + injectedBlocks + newContent.substring(mountStart);

fs.writeFileSync('src/pages/Dashboard.tsx', newContent);
console.log('Refactored Dashboard.tsx');
