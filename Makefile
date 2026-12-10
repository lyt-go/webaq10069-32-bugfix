.PHONY: install frontend build fixture fixture-server verify

install:
	cd frontend && npm ci

frontend:
	cd frontend && npm run dev

build:
	cd frontend && npm run build

# 生成旧版(1.2.3)/新版(1.2.4)真实脚本夹具（确定性字节数与指纹）
fixture:
	node backend/generate-fixtures.mjs

# 独立夹具服务器：http://127.0.0.1:8787
# （前端 dev server 已通过 Vite 插件同源挂载 /runtime，通常无需单独启动）
fixture-server: fixture
	node backend/server.mjs
