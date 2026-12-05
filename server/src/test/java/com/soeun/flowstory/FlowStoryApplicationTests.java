package com.soeun.flowstory;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest(properties = "flow-story.data-directory=build/test-data")
@AutoConfigureMockMvc
class FlowStoryApplicationTests {
    @Autowired MockMvc mvc;
    @Test void healthEndpointWorks() throws Exception {
        mvc.perform(get("/api/health")).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("UP"));
    }
    @Test void liveActivityTracksChangedFiles() throws Exception {
        mvc.perform(post("/api/activity").contentType("application/json")
                .content("{\"sessionId\":\"session-1\",\"turnId\":\"turn-1\",\"phase\":\"WORKING\",\"changed\":[\"client/App.vue\",\"server/Login.java\"]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.state").value("WORKING"))
                .andExpect(jsonPath("$.changedCount").value(2));
        mvc.perform(get("/api/activity/latest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.changedCount").value(2));
    }
    @Test void missingTaskReturns404() throws Exception {
        mvc.perform(get("/api/tasks/unknown")).andExpect(status().isNotFound());
    }
    @Test void invalidTaskIsRejectedBeforeGeneration() throws Exception {
        mvc.perform(post("/api/tasks").contentType("application/json").content("{}"))
                .andExpect(status().isBadRequest());
    }
}
