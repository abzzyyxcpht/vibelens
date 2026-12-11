package main

import (
	"net/http"

	"github.com/campus-lab/ai-research-backend/internal/metrics"
	"github.com/campus-lab/ai-research-backend/internal/proxy"
	"github.com/gin-gonic/gin"
)

func main() {
	router := gin.Default()
	router.GET("/gateway/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, metrics.FormatStatus("ok"))
	})
	router.GET("/gateway/fetch", func(c *gin.Context) {
		proxy.Forward(c.Writer, c.Request)
	})
	_ = router.Run(":8080")
}
