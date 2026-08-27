# Daoyuan Workshop API (`globalThis.DaoyuanWorkshopAPI`)

道渊工坊通过 SillyTavern 的 JS-Slash-Runner 全局发布机制提供公开 API，供第三方脚本与插件打开工坊，以及读取当前激活角色中已启用 Workshop MOD 的图片数据。

`DaoyuanWorkshopAPI` 是冻结对象，只开放同步的 `open()` 与异步的 `getImages()`。关闭、卸载、桥接注册、角色运行时和内部 Runtime 均不属于公开契约。

数据格式遵循上游 [`YttriumCarbide/Daoyuan`](https://github.com/YttriumCarbide/Daoyuan) 的 [`images.schema.json`](https://github.com/YttriumCarbide/Daoyuan/blob/main/images.schema.json) v2 规范，并与 `daoyuan-images` SDK 保持一致。

- 上游仓库：<https://github.com/YttriumCarbide/Daoyuan>
- Schema 定义：<https://github.com/YttriumCarbide/Daoyuan/blob/main/images.schema.json>
- 数据格式参考：<https://github.com/YttriumCarbide/Daoyuan/blob/main/images.json>
- 上游 SDK 文档：<https://github.com/YttriumCarbide/Daoyuan/blob/main/docs/sdk.md>

---

## 快速上手

### 1. 等待公开 API

第三方脚本必须先使用 JS-Slash-Runner 的标准发现协议，再从当前执行 Realm 读取全局：

```javascript
await waitGlobalInitialized('DaoyuanWorkshopAPI');
const workshop = globalThis.DaoyuanWorkshopAPI;
```

`waitGlobalInitialized()` 只表示该公开全局已经发布，并返回 `void`；它不返回 API 对象，也不保证图片数据已经就绪。不要用固定延迟、轮询或聊天事件猜测全局何时出现。

### 2. 打开道渊工坊

```javascript
await waitGlobalInitialized('DaoyuanWorkshopAPI');
globalThis.DaoyuanWorkshopAPI.open();
```

`open()` 同步返回 `void`，并与官方入口复用同一个宿主打开能力和唯一窗口。它只表示已请求打开工坊，不表示内嵌页面已经连接完成；加载、重试和失败恢复由工坊窗口统一呈现。正在应用本地更改时，调用不会打断当前操作。

### 3. 等待并读取图片索引

```javascript
await waitGlobalInitialized('DaoyuanWorkshopAPI');
const workshop = globalThis.DaoyuanWorkshopAPI;

try {
  const images = await workshop.getImages();
  console.log(images.data.entities);
} catch (error) {
  if (error?.code === 'WORKSHOP_IMAGES_UNAVAILABLE') {
    console.warn('当前角色没有可用的 Workshop 图片');
  } else {
    throw error;
  }
}
```

公开 API 有两层独立的就绪语义：

1. `waitGlobalInitialized('DaoyuanWorkshopAPI')` 等待 API 被发现；
2. `getImages()` 等待 Host 当前角色代的图片扫描完成，然后返回当前快照。

`getImages()` 本身不会发起第三方网络请求，也不会启动额外扫描。同一角色代的调用复用 Host 已在进行的刷新；如果等待期间角色从 A 切换到 B，调用会继续跟随 B，而不会返回 A 的过期结果或暴露内部“已被取代”错误。

### 4. 配合 `daoyuan-images` SDK 使用

返回的索引结构与上游 `images.json` 相同，可直接传给 `daoyuan-images` 的查询函数：

```javascript
import { getEntity, imagesForTheme } from 'daoyuan-images';

await waitGlobalInitialized('DaoyuanWorkshopAPI');
const index = await globalThis.DaoyuanWorkshopAPI.getImages();
const character = getEntity(index, '林雪');
const femaleImages = imagesForTheme(index, '林雪', 'female');
```

### 5. 原生 JavaScript 检索示例

```javascript
await waitGlobalInitialized('DaoyuanWorkshopAPI');
const index = await globalThis.DaoyuanWorkshopAPI.getImages();

const entity = index.data.entities['林雪'];
const defaultImage = entity?.images.find(image => image.theme === 'default')
  ?? entity?.images[0];
const battleImages = entity?.images.filter(image => image.tags.includes('battle'));

console.log(defaultImage?.url, battleImages);
```

---

## TypeScript 类型定义

所有返回的数据对象及数组均已递归冻结：

```typescript
interface Window {
  readonly DaoyuanWorkshopAPI?: DaoyuanWorkshopAPI;
}

interface DaoyuanWorkshopAPI {
  open(): void;
  getImages(): Promise<ImageIndexV2>;
}

interface ImageIndexV2 {
  readonly schemaVersion: 2;
  readonly data: {
    readonly entities: Readonly<Record<string, ImageEntityV2>>;
  };
}

interface ImageEntityV2 {
  /**
   * Workshop Character 映射为 character；
   * Workshop Worldbook 映射为 sect。
   */
  readonly type: 'character' | 'sect';
  readonly images: readonly ImageV2[];
}

interface ImageV2 {
  readonly url: string;
  readonly theme: string;
  readonly tags: readonly string[];
  readonly comment?: string;
}
```

---

## 行为与注意事项

1. **唯一公开入口**：Bootstrap 通过 JS-Slash-Runner 发布 `DaoyuanWorkshopAPI`。`window.__DaoyuanWorkshopRuntime__` 及其 `.api` 仅用于工坊内部所有权和生命周期管理，不受支持，也不应由第三方访问。
2. **最小权限**：公共 API 不提供 `close()`、`uninstall()`、桥接注册、Registry、ledger、角色随机能力或任意代码执行能力。
3. **Host 拥有图片就绪状态**：`getImages()` 只等待 Host 已拥有的当前刷新代并读取其冻结快照，不复制扫描状态，不建立第二套 ready 协议。
4. **数据范围与类型映射**：只包含当前角色已安装且已启用、ownership 与 ledger 校验通过并带图片的 Workshop 条目；Character 映射为 `character`，Worldbook 映射为 `sect`。
5. **实体合并**：同名同类型条目按稳定顺序合并图片并去重；同名跨类型冲突会令整次刷新失败关闭，不返回部分数据。
6. **统一失败语义**：当前角色无图片、扫描失败、数据冲突、运行时已卸载或没有可用快照时，`getImages()` 拒绝一个 `code: 'WORKSHOP_IMAGES_UNAVAILABLE'` 的错误，不返回空壳、陈旧或部分索引。
7. **生命周期**：卸载后的旧 API 不可复活；旧 `open()` 不再产生效果，旧 `getImages()` 的等待中调用与未来调用都会拒绝。后续重新安装会发布一个新的冻结 API 身份，第三方应重新执行标准全局发现流程。
