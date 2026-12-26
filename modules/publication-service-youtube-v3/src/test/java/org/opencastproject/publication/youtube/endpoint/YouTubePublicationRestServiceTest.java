/*
 * Licensed to The Apereo Foundation under one or more contributor license
 * agreements. See the NOTICE file distributed with this work for additional
 * information regarding copyright ownership.
 *
 *
 * The Apereo Foundation licenses this file to you under the Educational
 * Community License, Version 2.0 (the "License"); you may not use this file
 * except in compliance with the License. You may obtain a copy of the License
 * at:
 *
 *   http://opensource.org/licenses/ecl2.txt
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS, WITHOUT
 * WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.  See the
 * License for the specific language governing permissions and limitations under
 * the License.
 *
 */

package org.opencastproject.publication.youtube.endpoint;

import static org.junit.jupiter.api.Assertions.assertEquals;

import org.opencastproject.job.api.JobImpl;
import org.opencastproject.mediapackage.Attachment;
import org.opencastproject.mediapackage.MediaPackage;
import org.opencastproject.mediapackage.Track;
import org.opencastproject.publication.api.YouTubePublicationService;

import org.apache.commons.io.IOUtils;
import org.easymock.EasyMock;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;

import javax.ws.rs.core.Response;
import javax.ws.rs.core.Response.Status;

/**
 * Tests the parameter validation of the {@link YouTubePublicationRestService}
 */
public class YouTubePublicationRestServiceTest {

  private YouTubePublicationRestService restService;
  private String mediaPackage;

  @BeforeEach
  public void setUp() throws Exception {
    mediaPackage = IOUtils.toString(getClass().getResource("/mediapackage/manifest.xml"), StandardCharsets.UTF_8);

    YouTubePublicationService service = EasyMock.createMock(YouTubePublicationService.class);
    EasyMock.expect(service.publish(EasyMock.anyObject(MediaPackage.class), EasyMock.anyObject(Track.class),
        EasyMock.<Attachment>anyObject(), EasyMock.anyObject())).andReturn(new JobImpl(1)).anyTimes();
    EasyMock.expect(service.retract(EasyMock.anyObject(MediaPackage.class))).andReturn(new JobImpl(2)).anyTimes();
    EasyMock.replay(service);

    restService = new YouTubePublicationRestService();
    restService.setService(service);
  }

  private static void assertStatus(Status expected, Response response) {
    assertEquals(expected.getStatusCode(), response.getStatus());
  }

  @Test
  public void testPublish() {
    assertStatus(Status.OK, restService.publish(mediaPackage, "track-1", "", null));
  }

  @Test
  public void testPublishWithInvalidParameters() {
    assertStatus(Status.BAD_REQUEST, restService.publish(null, "track-1", "", null));
    assertStatus(Status.BAD_REQUEST, restService.publish("", "track-1", "", null));
    assertStatus(Status.BAD_REQUEST, restService.publish("no media package", "track-1", "", null));
    assertStatus(Status.BAD_REQUEST, restService.publish(mediaPackage, null, "", null));
    assertStatus(Status.BAD_REQUEST, restService.publish(mediaPackage, "unknown", "", null));
  }

  @Test
  public void testRetract() {
    assertStatus(Status.OK, restService.retract(mediaPackage));
  }

  @Test
  public void testRetractWithInvalidMediaPackage() {
    assertStatus(Status.BAD_REQUEST, restService.retract(null));
    assertStatus(Status.BAD_REQUEST, restService.retract(""));
    assertStatus(Status.BAD_REQUEST, restService.retract("no media package"));
  }
}
