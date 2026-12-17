# 点餐助手

**[下载手机交互演示](https://github.com/XiongShark/order-assistant/raw/refs/heads/main/docs/demo/index.html)**　·　[查看演示源码](docs/demo/index.html)

用浏览器打开下载的 HTML 文件即可试用。可以先点一份春卷，保存后在「未交付」里跟进出餐，再到「统计」查看营业额和菜品销量。演示使用模拟订单，刷新后恢复初始数据。

**[在线试玩 · 手机直接打开](https://aurora-horizon-sapphire.pagey.site/)**

一个适合单台柜台设备的手机网页。点菜后自动合计，保存后生成取餐号，适合小吃店、快餐店、饮品店和其他柜台点餐场景。

## 手机界面

| 点餐 | 部分打包 | 取餐队列 |
| :---: | :---: | :---: |
| <a href="screenshots/ordering.png"><img src="screenshots/ordering.png" width="220" alt="点餐菜单、份数按钮和底部实时合计"></a> | <a href="screenshots/partial-takeaway.png"><img src="screenshots/partial-takeaway.png" width="220" alt="两份春卷分别选择一份堂食和一份打包"></a> | <a href="screenshots/pickup-queue.png"><img src="screenshots/pickup-queue.png" width="220" alt="未交付队列按取餐号显示堂食和打包菜品的待做、待领取状态"></a> |

## 柜台使用

1. **点餐**。点菜名加一份，用「＋」「－」改数量。先交付现给的菜，再点「保存并下一单」。
2. **堂食和打包**。可以整单打包，也可以逐菜选择打包份数。同一道菜的堂食和打包进度分开记录。
3. **出餐**。在「未交付」按取餐号找单。菜做好后点「已做好」，交给客人后点「已交付」。
4. **日结**。在「统计」切换日期，查看开单数、交齐单数和各菜销量。销量按下单日期计，交齐单数按实际交齐日期计。
5. **换成自己的菜单**。在「管理菜单」搜索、新增、改价、上架、下架或删除菜品。项目预设了 16 道菜品，便于试单，也可以按自己的营业菜单调整。已保存的订单保留成交时的菜名、份数和单价。

菜单、草稿和订单通过 IndexedDB 保存在当前浏览器。使用 HTTPS 或本机预览时，首次打开并显示「可离线使用」后，网页可以断网运行。日常使用请固定同一个网址和浏览器。清除网站数据会删除本机记录。

## 本地运行

在仓库根目录启动静态服务器。

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory docs
```

在浏览器访问 `http://127.0.0.1:8000/`。当天日期和取餐时间使用设备时区。

使用 Node.js 20 或更新版本运行测试。

```sh
node --test
```

`docs/` 可以直接发布到 HTTPS 静态托管，包括 GitHub Pages 的 `main` 分支下的 `/docs`。

## 产品与开发

查看[产品需求文档（PRD）](PRD.md)了解现场痛点、方案取舍和试用验证计划。[开发记录](DEVELOPMENT.md)和 Git 提交历史记录各阶段实现。

本仓库暂未附加开源许可证。
